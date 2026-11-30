import * as vscode from 'vscode';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { fetchModels, toChatInfo, visibleModels } from './models';
import { fetchEfforts, effortsFor, supportsThinking, EFFORT_IDS, type EffortId } from './efforts';
import { buildRequest, gatewayHeaders } from './gateway';
import { strings } from './i18n';
import { streamFromReadable, type IStreamHandlers } from './minimax/client';
import type { RateTracker } from './rate';
import type { ModelSpeedStore } from './modelSpeedStore';

const SECRET_KEY = 'minimaxAdapter.apiKey';

/** Language model provider that exposes MiniMax models in Copilot Chat. */
export class MiniMaxChatProvider implements vscode.LanguageModelChatProvider, vscode.Disposable {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeLanguageModelChatInformation = this.emitter.event;
  private readonly ready: Promise<void>;
  private disposed = false;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly rateTracker?: RateTracker,
    private readonly modelSpeedStore?: ModelSpeedStore,
  ) {
    context.subscriptions.push(
      this.emitter,
      context.secrets.onDidChange((e) => {
        if (e.key === SECRET_KEY) this.emitter.fire();
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('minimaxAdapter')) this.emitter.fire();
      }),
    );
    // 预取模型目录与思考层级，避免 Copilot 首次查询时拿到空信息并缓存。
    this.ready = Promise.all([
      fetchModels(true).catch(() => []),
      fetchEfforts().catch(() => new Map()),
    ]).then(() => this.emitter.fire());
  }

  /** API key: native provider config first, then settings.json, then SecretStorage. */
  async getApiKey(nativeKey?: unknown): Promise<string | undefined> {
    if (typeof nativeKey === 'string' && nativeKey.trim()) return nativeKey.trim();
    const fromSettings = vscode.workspace.getConfiguration('minimaxAdapter').get<string>('apiKey')?.trim();
    if (fromSettings) return fromSettings;
    return (await this.context.secrets.get(SECRET_KEY))?.trim() || undefined;
  }

  /**
   * 密钥双写：settings.json（跨重启、跨 profile 可读）+ SecretStorage。
   * 写完立即读回校验，避免 profile 隔离导致「提示已保存但实际读不到」。
   */
  async setApiKey(key: string): Promise<void> {
    const trimmed = key.trim();
    await vscode.workspace
      .getConfiguration('minimaxAdapter')
      .update('apiKey', trimmed, vscode.ConfigurationTarget.Global);
    if (trimmed) {
      await this.context.secrets.store(SECRET_KEY, trimmed);
    } else {
      await this.context.secrets.delete(SECRET_KEY);
    }

    const verify = await this.getApiKey();
    if (trimmed && verify !== trimmed) {
      throw new Error(
        'Key was written to settings.json but cannot be read back. '
        + 'Your VS Code window is running a profile whose settings are isolated; '
        + 'set "minimaxAdapter.apiKey" directly in that profile\'s settings.json.',
      );
    }
    this.emitter.fire();
  }

  async refreshModels(): Promise<void> {
    try {
      await fetchModels(true);
      this.emitter.fire();
    } catch {
      // Keep the cached catalog if the refresh fails.
    }
  }

  /** Notify Copilot Chat to re-query model information. */
  refresh(): void {
    this.emitter.fire();
  }

  async provideLanguageModelChatInformation(options: vscode.PrepareLanguageModelChatModelOptions): Promise<vscode.LanguageModelChatInformation[]> {
    if (this.disposed) return [];
    await this.ready;
    const hasKey = (await this.getApiKey(options.configuration?.apiKey)) !== undefined;
    const maxTokens = vscode.workspace.getConfiguration('minimaxAdapter').get<number>('maxTokens') ?? 16_384;
    if (visibleModels().length === 0) await fetchModels().catch(() => []);
    const models = visibleModels();
    const efforts = await Promise.all(models.map((model) => effortsFor(model.id)));
    return models.map((model, i) => toChatInfo(model, hasKey, maxTokens, efforts[i]));
  }

  async provideLanguageModelChatResponse(
    model: vscode.LanguageModelChatInformation,
    messages: readonly vscode.LanguageModelChatRequestMessage[],
    options: vscode.ProvideLanguageModelChatResponseOptions,
    progress: vscode.Progress<vscode.LanguageModelResponsePart>,
    token: vscode.CancellationToken,
  ): Promise<void> {
    const apiKey = await this.getApiKey(options.modelConfiguration?.apiKey);
    if (!apiKey) throw new Error(strings().setKey);

    const config = vscode.workspace.getConfiguration('minimaxAdapter');
    const baseUrl = config.get<string>('baseUrl') ?? 'https://api.minimax.cn/anthropic';
    const maxTokens = config.get<number>('maxTokens') ?? 16_384;
    const timeoutMs = config.get<number>('timeoutMs') ?? 600_000;
    const selectedEffort = options.modelConfiguration?.reasoningEffort;
    const effort: EffortId | undefined = typeof selectedEffort === 'string' && (EFFORT_IDS as readonly string[]).includes(selectedEffort)
      ? selectedEffort as EffortId
      : undefined;

    const envelope = {
      url: `${baseUrl.replace(/\/+$/, '')}/v1/messages`,
      headers: gatewayHeaders(apiKey),
      body: JSON.stringify(buildRequest(model.id, messages, options, maxTokens, effort, supportsThinking(model.id))),
    };

    const script = join(this.context.extensionPath, 'out', 'upstream.mjs');
    const child = spawn(process.execPath, [script], { stdio: ['pipe', 'pipe', 'pipe'] });
    const stdin = child.stdin;
    const stdout = child.stdout;
    if (!stdin || !stdout) {
      child.kill();
      throw new Error('Failed to create MiniMax upstream streams');
    }

    let stderr = '';
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < 8_192) stderr += chunk.toString();
    });
    const cancelSub = token.onCancellationRequested(() => child.kill());

    let requestTokens = 0;
    let firstTokenAt = 0;
    let lastTokenAt = 0;
    let outputTokens = 0;
    let usageAt = 0;
    const handlers: IStreamHandlers = {
      onText: (text) => {
        const now = Date.now();
        if (firstTokenAt === 0) firstTokenAt = now;
        lastTokenAt = now;
        requestTokens += Math.max(1, Math.round(text.length / 4));
        this.rateTracker?.record(text.length);
        progress.report(new vscode.LanguageModelTextPart(text));
      },
      onThinking: (text) => {
        const now = Date.now();
        if (firstTokenAt === 0) firstTokenAt = now;
        lastTokenAt = now;
        requestTokens += Math.max(1, Math.round(text.length / 4));
        this.rateTracker?.record(text.length);
        if (typeof vscode.LanguageModelThinkingPart === 'function') {
          progress.report(new vscode.LanguageModelThinkingPart(text));
        }
      },
      onToolCall: (id, name, input) => {
        progress.report(new vscode.LanguageModelToolCallPart(id, name, safeParseObject(input)));
      },
      onUsage: (_input, output) => {
        // 服务端给出的真实输出 token 数（含 thinking 与工具参数），在流末尾上报；
        // 同时记录到达时刻，作为生成窗口的终点。
        if (output > 0) {
          outputTokens = output;
          usageAt = Date.now();
        }
      },
    };

    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = (error?: Error): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (error) reject(error);
          else resolve();
        };
        const timer = setTimeout(() => {
          child.kill();
          finish(new Error('MiniMax upstream request timed out'));
        }, timeoutMs);

        stdin.on('error', (error) => {
          child.kill();
          finish(error);
        });
        stdin.write(JSON.stringify(envelope), (error) => {
          if (error) {
            child.kill();
            finish(error);
          }
        });
        stdin.end();

        void streamFromReadable(stdout, handlers).catch((error: unknown) => {
          child.kill();
          finish(error instanceof Error ? error : new Error(String(error)));
        });
        child.on('error', (error) => finish(error));
        child.on('close', (code) => {
          if (settled) return;
          if (code !== 0 && !token.isCancellationRequested) {
            finish(new Error(`MiniMax upstream exited with code ${code}: ${stderr.trim()}`));
          } else {
            finish();
          }
        });
      });
    } finally {
      cancelSub.dispose();
      // 分子优先用服务端上报的真实输出 token（含 thinking/工具参数），
      // 缺失时退回按字符估算的流式增量；两者都以「首个 token → usage 到达」为窗口。
      // 首末 token 间隔过短说明 SSE 被缓冲成大块，无法得知真实生成耗时，此时不记录，
      // 避免用 1 秒下限或端到端耗时猜出一个虚高的速率。
      const generatedTokens = outputTokens > 0 ? outputTokens : requestTokens;
      const endAt = usageAt > 0 ? usageAt : lastTokenAt;
      const generationMs = endAt - firstTokenAt;
      if (firstTokenAt > 0 && generatedTokens > 0 && generationMs >= 150) {
        this.modelSpeedStore?.record(model.id, generatedTokens / (generationMs / 1_000));
      }
    }
  }

  provideTokenCount(
    _model: vscode.LanguageModelChatInformation,
    text: string | vscode.LanguageModelChatRequestMessage,
  ): Thenable<number> {
    const value = typeof text === 'string' ? text : text.content
      .filter((p): p is vscode.LanguageModelTextPart => p instanceof vscode.LanguageModelTextPart)
      .map((p) => p.value)
      .join('');
    return Promise.resolve(Math.ceil(value.length / 4));
  }

  dispose(): void {
    this.disposed = true;
  }
}

function safeParseObject(input: string): object {
  try {
    const parsed: unknown = JSON.parse(input);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}
