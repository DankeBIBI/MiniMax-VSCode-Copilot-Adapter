import * as vscode from 'vscode';
import { MiniMaxChatProvider } from './provider';
import { UsageStatusBar } from './statusBar';
import { RateTracker } from './rate';
import { ModelSpeedStore } from './modelSpeedStore';
import { strings } from './i18n';
import { browserLogin } from './browserLogin';

/** 登录时抓取的各周期原始 JSON（存 SecretStorage），带采集时间。 */
const OVERVIEW_KEY = 'minimaxAdapter.overview';

/** 登录快照：payload 为各周期原始 JSON，capturedAt 为采集时间戳。 */
interface OverviewSnapshot {
  capturedAt: number;
  payload: Record<string, string>;
}

let provider: MiniMaxChatProvider | undefined;
let statusBar: UsageStatusBar | undefined;
let output: vscode.OutputChannel | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  output = vscode.window.createOutputChannel('MiniMax Adapter');
  context.subscriptions.push(output);
  output.appendLine('[MiniMax] activate() started');

  const rateTracker = new RateTracker();
  const modelSpeedStore = new ModelSpeedStore(context.globalState);
  provider = new MiniMaxChatProvider(context, rateTracker, modelSpeedStore);

  context.subscriptions.push(
    vscode.lm.registerLanguageModelChatProvider('minimax', provider),
    vscode.commands.registerCommand('minimaxAdapter.setApiKey', async () => {
      const s = strings();
      const action = await vscode.window.showQuickPick(
        [
          { label: s.manageUpdateKey, value: 'update' },
          { label: s.manageClearKey, value: 'clear' },
          { label: s.manageOpenSettings, value: 'settings' },
        ],
        { placeHolder: s.manageTitle },
      );
      if (!action) return;
      if (action.value === 'settings') {
        await vscode.commands.executeCommand('workbench.action.openSettings', 'minimaxAdapter.apiKey');
        return;
      }
      if (action.value === 'clear') {
        await provider?.setApiKey('');
        void vscode.window.showInformationMessage(s.manageKeyCleared);
        return;
      }
      const key = await vscode.window.showInputBox({
        prompt: s.manageKeyPrompt,
        password: true,
        ignoreFocusOut: true,
        placeHolder: 'sk-...',
      });
      if (key === undefined) return;
      const trimmed = key.trim();
      if (!trimmed) {
        void vscode.window.showWarningMessage(s.manageKeyEmpty);
        return;
      }
      await provider?.setApiKey(trimmed);
      void vscode.window.showInformationMessage(s.manageKeySaved);
    }),
    vscode.commands.registerCommand('minimaxAdapter.refreshModels', async () => {
      await provider?.refreshModels();
      void vscode.window.showInformationMessage('MiniMax models refreshed.');
    }),
    provider,
  );

  /** 打开受控浏览器完成登录并保存用量快照。 */
  const signInHandler = async (): Promise<void> => {
    const s = strings();
    output?.appendLine('[MiniMax] opening controlled browser for login');
    try {
      const result = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: s.loginProgress, cancellable: false },
        async () => await browserLogin({
          url: 'https://platform.minimax.cn/console/usage',
          timeoutMs: 5 * 60 * 1000,
          log: (message) => output?.appendLine(`[MiniMax] ${message}`),
        }),
      );
      const snapshot: OverviewSnapshot = { capturedAt: Date.now(), payload: result.payload };
      await context.secrets.store(OVERVIEW_KEY, JSON.stringify(snapshot));
      output?.appendLine(`[MiniMax] usage captured via ${result.browser}: ${Object.keys(result.payload).join(',')}`);
      void vscode.window.showInformationMessage(s.loginSuccess);
      await statusBar?.refresh();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      output?.appendLine(`[MiniMax] login failed: ${message}`);
      void vscode.window.showErrorMessage(`${s.loginFailed}: ${message}`);
    }
  };

  try {
    statusBar = new UsageStatusBar(
      context.extensionUri,
      () => provider?.getApiKey() ?? Promise.resolve(undefined),
      async () => {
        const raw = await context.secrets.get(OVERVIEW_KEY);
        if (!raw) return undefined;
        try {
          const parsed: unknown = JSON.parse(raw);
          if (isOverviewSnapshot(parsed)) return parsed.payload;
          if (isOverviewPayload(parsed)) return parsed;
          return undefined;
        } catch {
          return undefined;
        }
      },
      rateTracker,
      modelSpeedStore,
    );
    context.subscriptions.push(
      statusBar,
      vscode.commands.registerCommand('minimaxAdapter.showUsage', () => void statusBar?.showPanel()),
      vscode.commands.registerCommand('minimaxAdapter.refreshUsage', async () => {
        await statusBar?.refresh();
        // 只刷新已打开的面板，不主动弹登录。
        statusBar?.refreshPanelIfOpen();
        void vscode.window.showInformationMessage(strings().usageRefreshed);
      }),
      vscode.commands.registerCommand('minimaxAdapter.setCookie', signInHandler),
      vscode.commands.registerCommand('minimaxAdapter.signIn', signInHandler),
      vscode.commands.registerCommand('minimaxAdapter.clearModelSpeeds', () => {
        modelSpeedStore.clear();
        // 纯本地操作：只刷新已打开的面板，不触发登录引导。
        statusBar?.refreshPanelIfOpen();
        void vscode.window.showInformationMessage(strings().speedDataCleared);
      }),
    );
    output.appendLine('[MiniMax] status bar created');
  } catch (error) {
    output.appendLine(`[MiniMax] status bar FAILED: ${error instanceof Error ? error.stack : String(error)}`);
  }

  // Do not await Copilot activation: it queries this provider back.
  void Promise.resolve()
    .then(() => vscode.extensions.getExtension('github.copilot-chat')?.activate())
    .catch(() => undefined);
  output.appendLine('[MiniMax] activate() done');
}

export function deactivate(): void {
  statusBar = undefined;
  provider = undefined;
}

/** 判断是否为带时间戳的登录快照。 */
function isOverviewSnapshot(value: unknown): value is OverviewSnapshot {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.capturedAt === 'number' && isOverviewPayload(record.payload);
}

/** 判断是否为旧的纯 payload 格式。 */
function isOverviewPayload(value: unknown): value is Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  return Object.values(value as Record<string, unknown>).every((v) => typeof v === 'string');
}
