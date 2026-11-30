import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

/** 各周期 usage_overview 的原始 JSON 文本。 */
export type OverviewPayload = Record<string, string>;

export interface LoginResult {
  browser: string;
  payload: OverviewPayload;
}

const CANDIDATES = [
  { name: 'Edge', path: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' },
  { name: 'Edge', path: 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe' },
  { name: 'Chrome', path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' },
  { name: 'Chrome', path: 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe' },
];

function findBrowser(): { name: string; exe: string } | undefined {
  const hit = CANDIDATES.find((c) => existsSync(c.path));
  return hit ? { name: hit.name, exe: hit.path } : undefined;
}

/** 独立 profile，避免与日常浏览器抢调试端口。 */
function profileDir(): string {
  const base = process.env.LOCALAPPDATA ?? tmpdir();
  return join(base, 'minimax-copilot-adapter', 'browser');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 终止整个进程树。Edge 会派生 renderer/gpu/utility 等子进程，
 * 只 kill 主进程会残留并占用 profile 锁，导致下次登录启动失败。
 */
function killTree(pid: number | undefined, log?: (message: string) => void): void {
  if (!pid) return;
  if (process.platform === 'win32') {
    try {
      const child = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
      child.on('error', (error) => log?.(`taskkill failed for pid ${pid}: ${error.message}`));
      return;
    } catch (error) {
      log?.(`taskkill threw for pid ${pid}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  try {
    process.kill(pid);
  } catch (error) {
    log?.(`kill failed for pid ${pid}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

interface DevToolsInfo {
  port: number;
  wsPath: string;
}

function readPortFile(path: string): DevToolsInfo | undefined {
  if (!existsSync(path)) return undefined;
  const lines = readFileSync(path, 'utf8').trim().split('\n');
  if (lines.length < 2) return undefined;
  const port = Number.parseInt(lines[0].trim(), 10);
  const wsPath = lines[1].trim();
  if (!Number.isFinite(port) || port <= 0 || !wsPath.startsWith('/')) return undefined;
  return { port, wsPath };
}

async function waitForDevTools(path: string, timeoutMs: number): Promise<DevToolsInfo> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const info = readPortFile(path);
    if (info) return info;
    await sleep(300);
  }
  throw new Error('浏览器未开启调试端口。若该 profile 已被另一个窗口占用，请关闭后重试。');
}

/** 端口文件可能是上次遗留的，必须实际探测一次才算可用。 */
async function isDevToolsAlive(info: DevToolsInfo): Promise<boolean> {
  try {
    const response = await fetch(`http://127.0.0.1:${info.port}/json/version`, {
      signal: AbortSignal.timeout(2_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** 在登录页里请求三个周期的用量数据；未登录时返回 null。 */
const FETCH_EXPRESSION = `(async () => {
  const periods = ['1d', '7d', '30d'];
  const out = {};
  for (const p of periods) {
    try {
      const r = await fetch('https://www.minimax.cn/backend/account/token_plan/usage_overview?period=' + p, {
        credentials: 'include',
        headers: { accept: 'application/json' },
      });
      if (!r.ok) continue;
      const text = await r.text();
      const j = JSON.parse(text);
      if (j && (j.language_model_token !== undefined || j.trend !== undefined)) out[p] = text;
    } catch (e) {}
  }
  return Object.keys(out).length > 0 ? out : null;
})()`;

interface CdpClient {
  send(method: string, params?: unknown, sessionId?: string): Promise<unknown>;
  close(): void;
}

async function openCdp(url: string): Promise<CdpClient> {
  const WebSocketCtor = (globalThis as { WebSocket?: unknown }).WebSocket;
  if (typeof WebSocketCtor !== 'function') {
    throw new Error('当前运行环境不支持 WebSocket，无法驱动浏览器。');
  }
  const socket = new (WebSocketCtor as new (u: string) => WebSocket)(url);
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('连接调试端口超时')), 8_000);
    socket.addEventListener('open', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('连接调试端口失败'));
    }, { once: true });
  });

  let nextId = 1;
  return {
    async send(method, params, sessionId) {
      const id = nextId++;
      const message: Record<string, unknown> = { id, method };
      if (params !== undefined) message.params = params;
      if (sessionId) message.sessionId = sessionId;

      const reply = await new Promise<string>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${method} 超时`)), 20_000);
        const onMessage = (event: MessageEvent): void => {
          let data: { id?: number };
          try {
            data = JSON.parse(String(event.data)) as { id?: number };
          } catch {
            return;
          }
          if (data.id !== id) return;
          clearTimeout(timer);
          socket.removeEventListener('message', onMessage);
          resolve(String(event.data));
        };
        socket.addEventListener('message', onMessage);
        socket.send(JSON.stringify(message));
      });
      return JSON.parse(reply);
    },
    close() {
      try {
        socket.close();
      } catch {
        // 忽略
      }
    },
  };
}

/**
 * 启动受控浏览器让用户登录，登录后直接在该页面请求用量接口。
 * 不读取、不存储 Cookie，规避 HttpOnly 与 CDP 兼容问题。
 */
export async function browserLogin(options: {
  url: string;
  timeoutMs: number;
  log?: (message: string) => void;
}): Promise<LoginResult> {
  const browser = findBrowser();
  if (!browser) throw new Error('未找到 Edge 或 Chrome，无法自动登录。');

  const dir = profileDir();
  mkdirSync(dir, { recursive: true });
  const portFile = join(dir, 'DevToolsActivePort');

  // 端口文件可能是上次残留：只有实际可连才复用，否则清掉重新启动。
  let info = readPortFile(portFile);
  if (info && !(await isDevToolsAlive(info))) {
    rmSync(portFile, { force: true });
    info = undefined;
  }

  let child: ChildProcess | undefined;
  if (!info) {
    // 不 detach：Windows 下 detached 子进程可能随父进程退出被回收。
    child = spawn(
      browser.exe,
      [
        `--user-data-dir=${dir}`,
        '--remote-debugging-port=0',
        '--no-first-run',
        '--no-default-browser-check',
        options.url,
      ],
      { stdio: 'ignore' },
    );
    child.on('error', () => undefined);
    info = await waitForDevTools(portFile, 30_000);
  }

  const deadline = Date.now() + options.timeoutMs;
  let attempt = 0;

  while (Date.now() < deadline) {
    attempt += 1;
    const client = await openCdp(`ws://127.0.0.1:${info.port}${info.wsPath}`).catch((e: unknown) => {
      options.log?.(`[attempt ${attempt}] CDP connect failed: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    });
    if (!client) {
      await sleep(2_000);
      continue;
    }

    try {
      const targets = await client.send('Target.getTargets') as {
        result?: { targetInfos?: Array<{ targetId?: string; type?: string; url?: string }> };
      };
      const pages = targets.result?.targetInfos?.filter((t) => t.type === 'page') ?? [];
      const page = pages.find((t) => (t.url ?? '').includes('minimax'));
      if (!page?.targetId) {
        options.log?.(`[attempt ${attempt}] minimax page not ready. pages=${pages.map((p) => p.url).join(' | ')}`);
        await sleep(2_000);
        continue;
      }

      const attached = await client.send('Target.attachToTarget', {
        targetId: page.targetId,
        flatten: true,
      }) as { result?: { sessionId?: string } };
      const sessionId = attached.result?.sessionId;
      if (!sessionId) {
        await sleep(2_000);
        continue;
      }

      const evaluated = await client.send('Runtime.evaluate', {
        expression: FETCH_EXPRESSION,
        awaitPromise: true,
        returnByValue: true,
      }, sessionId) as {
        result?: { result?: { value?: unknown }; exceptionDetails?: unknown };
      };

      if (!evaluated.result?.exceptionDetails) {
        const payload = evaluated.result?.result?.value as OverviewPayload | null;
        if (payload && Object.keys(payload).length > 0) {
          killTree(child?.pid, options.log);
          return { browser: browser.name, payload };
        }
        options.log?.(`[attempt ${attempt}] fetch returned empty (not logged in yet)`);
      } else {
        const exc = (evaluated.result.exceptionDetails as { text?: string }).text;
        options.log?.(`[attempt ${attempt}] evaluate exception: ${exc}`);
      }
    } catch (e) {
      options.log?.(`[attempt ${attempt}] CDP error: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      client.close();
    }

    await sleep(2_000);
  }

  // 超时：清理残留浏览器进程，避免 profile 锁影响下次登录。
  killTree(child?.pid, options.log);
  throw new Error('等待超时，未在浏览器中检测到 MiniMax 登录。');
}
