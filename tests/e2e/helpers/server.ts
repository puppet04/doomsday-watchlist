import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import net, { type AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { HealthResponse } from './types';

const HELPERS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const E2E_ROOT = path.resolve(HELPERS_DIR, '..');
export const REPO_ROOT = path.resolve(E2E_ROOT, '../..');

const DEFAULT_TOKEN_SECRET = 'e2e-test-secret-do-not-use-in-prod';
const MAX_LOG_BYTES = 64 * 1024;
let warnedMissingStaticDir = false;

export interface E2ERuntimeState {
  mode: 'external' | 'managed';
  baseUrl: string;
  pid: number | null;
  dbDir: string | null;
  databasePath: string | null;
  health: HealthResponse;
}

export interface SpawnServerOptions {
  databasePath?: string;
  dbDir?: string | null;
  ownsDbDir?: boolean;
  envOverrides?: Record<string, string>;
  unsetEnv?: string[];
  tokenSecret?: string;
  corsOrigin?: string;
  startupTimeoutMs?: number;
}

export interface ManagedServer {
  readonly baseUrl: string;
  readonly port: number;
  readonly pid: number;
  readonly databasePath: string;
  readonly dbDir: string | null;
  readonly health: HealthResponse;
  stop(options?: { keepDatabase?: boolean }): Promise<void>;
  restart(
    overrides?: Pick<SpawnServerOptions, 'envOverrides' | 'unsetEnv' | 'startupTimeoutMs'>,
  ): Promise<ManagedServer>;
  getLogs(): { stdout: string; stderr: string };
}

export interface RateLimitTarget {
  readonly baseUrl: string;
  readonly isIsolated: boolean;
  stop(): Promise<void>;
}

interface ActiveServerRecord {
  pid: number;
  dbDir: string | null;
  ownsDbDir: boolean;
}

const activeServers = new Set<ActiveServerRecord>();
let exitHooksRegistered = false;

function registerProcessExitHooks(): void {
  if (exitHooksRegistered) return;
  exitHooksRegistered = true;

  const emergencyCleanup = (): void => {
    for (const record of activeServers) {
      try {
        process.kill(record.pid, 'SIGKILL');
      } catch {
        // Process already exited.
      }
      if (record.ownsDbDir && record.dbDir) {
        try {
          fs.rmSync(record.dbDir, { recursive: true, force: true });
        } catch {
          // Best-effort temp dir cleanup on abrupt exit.
        }
      }
    }
    activeServers.clear();
  };

  process.on('exit', emergencyCleanup);
  process.on('SIGINT', () => {
    emergencyCleanup();
    process.exit(130);
  });
  process.on('SIGTERM', () => {
    emergencyCleanup();
    process.exit(143);
  });
}

export function getRuntimeStatePath(runId = process.env.E2E_RUN_ID): string {
  const safeId = (runId && runId.trim()) || 'default';
  return path.join(os.tmpdir(), `doomsday-e2e-runtime-${safeId}.json`);
}

export function writeRuntimeState(state: E2ERuntimeState): void {
  fs.writeFileSync(getRuntimeStatePath(), JSON.stringify(state, null, 2), 'utf8');
}

export function readRuntimeState(): E2ERuntimeState | null {
  const filePath = getRuntimeStatePath();
  if (!fs.existsSync(filePath)) return null;
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw) as E2ERuntimeState;
}

export function removeRuntimeState(): void {
  const filePath = getRuntimeStatePath();
  try {
    fs.rmSync(filePath, { force: true });
  } catch {
    // Ignore if already removed.
  }
}

export function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid E2E_BASE_URL "${rawUrl}": must be a valid http:// or https:// URL.`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(
      `Invalid E2E_BASE_URL "${rawUrl}": protocol must be http: or https:, got ${parsed.protocol}`,
    );
  }
  return trimmed;
}

export function getResolvedBaseUrl(): string {
  if (process.env.E2E_RESOLVED_BASE_URL) {
    return normalizeBaseUrl(process.env.E2E_RESOLVED_BASE_URL);
  }
  if (process.env.E2E_BASE_URL) {
    return normalizeBaseUrl(process.env.E2E_BASE_URL);
  }
  const state = readRuntimeState();
  if (state?.baseUrl) {
    return normalizeBaseUrl(state.baseUrl);
  }
  throw new Error(
    'Unable to resolve E2E baseURL. Ensure globalSetup ran or set E2E_BASE_URL=http://<host>:<port>.',
  );
}

export function getServerEntryPath(): string {
  if (process.env.E2E_SERVER_ENTRY && process.env.E2E_SERVER_ENTRY.trim().length > 0) {
    return path.resolve(process.env.E2E_SERVER_ENTRY.trim());
  }
  return path.join(REPO_ROOT, 'apps', 'server', 'dist', 'index.js');
}

export function getStaticDirPath(): string {
  return path.join(REPO_ROOT, 'apps', 'web', 'dist');
}

export function canSpawnLocalServer(): boolean {
  return fs.existsSync(getServerEntryPath());
}

export async function allocateFreePort(host = '127.0.0.1'): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', reject);
    srv.listen(0, host, () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Failed to allocate ephemeral TCP port.')));
        return;
      }
      const { port } = addr as AddressInfo;
      srv.close((closeErr) => {
        if (closeErr) reject(closeErr);
        else resolve(port);
      });
    });
  });
}

function appendBounded(current: string, chunk: Buffer | string): string {
  const next = current + chunk.toString();
  if (Buffer.byteLength(next, 'utf8') <= MAX_LOG_BYTES) {
    return next;
  }
  return next.slice(-MAX_LOG_BYTES);
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return code === 'EPERM';
  }
}

export async function stopProcess(
  pid: number,
  timeoutMs = 5_000,
  child?: ChildProcess,
): Promise<void> {
  if (!isProcessAlive(pid)) return;

  const waitUntilExited = (limitMs: number): Promise<boolean> =>
    new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (exited: boolean): void => {
        if (settled) return;
        settled = true;
        clearInterval(pollTimer);
        clearTimeout(deadlineTimer);
        child?.off('exit', onExit);
        resolve(exited);
      };
      const onExit = (): void => done(true);
      child?.once('exit', onExit);

      const pollTimer = setInterval(() => {
        if (!isProcessAlive(pid)) done(true);
      }, 50);
      pollTimer.unref();

      const deadlineTimer = setTimeout(() => done(!isProcessAlive(pid)), limitMs);
      deadlineTimer.unref();
    });

  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    return;
  }

  const exitedGracefully = await waitUntilExited(timeoutMs);
  if (exitedGracefully) return;

  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    return;
  }
  await waitUntilExited(2_000);
}

export async function waitForHealth(
  baseUrl: string,
  timeoutMs = 15_000,
  opts?: { pollIntervalMs?: number; crashPromise?: Promise<never> },
): Promise<HealthResponse> {
  const pollIntervalMs = opts?.pollIntervalMs ?? 120;
  const deadline = Date.now() + timeoutMs;
  let lastReason = 'No response received';

  const pollLoop = async (): Promise<HealthResponse> => {
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`${baseUrl}/api/health`, {
          method: 'GET',
          headers: { accept: 'application/json' },
          signal: AbortSignal.timeout(2_000),
        });
        const text = await res.text();
        if (res.status === 200) {
          const body = JSON.parse(text) as Partial<HealthResponse>;
          if (body.status === 'ok') {
            return body as HealthResponse;
          }
          lastReason = `HTTP 200 but unexpected health payload: ${text.slice(0, 300)}`;
        } else {
          lastReason = `HTTP ${res.status}: ${text.slice(0, 300)}`;
        }
      } catch (err) {
        lastReason = err instanceof Error ? err.message : String(err);
      }
      await new Promise((r) => setTimeout(r, pollIntervalMs));
    }
    throw new Error(
      `Timed out waiting ${timeoutMs}ms for GET ${baseUrl}/api/health -> 200 { status: "ok" }. Last error: ${lastReason}`,
    );
  };

  if (opts?.crashPromise) {
    return Promise.race([pollLoop(), opts.crashPromise]);
  }
  return pollLoop();
}

export async function spawnManagedServer(
  options: SpawnServerOptions = {},
): Promise<ManagedServer> {
  registerProcessExitHooks();

  const serverEntry = getServerEntryPath();
  if (!fs.existsSync(serverEntry)) {
    throw new Error(
      [
        `E2E server build artifact not found: ${serverEntry}`,
        'Run `npm run build` from the repository root before executing E2E tests,',
        'or point E2E_BASE_URL=http://<host>:<port> to an already-running server.',
      ].join('\n'),
    );
  }

  const staticDir = getStaticDirPath();
  if (!warnedMissingStaticDir && !fs.existsSync(path.join(staticDir, 'index.html'))) {
    warnedMissingStaticDir = true;
    console.warn(
      `[e2e] Warning: frontend build not found at ${path.join(staticDir, 'index.html')}. Pure API/WS specs can run, but UI specs require \`npm run build\`.`,
    );
  }

  const createdTempDir = !options.databasePath;
  const dbDir = createdTempDir
    ? fs.mkdtempSync(path.join(os.tmpdir(), 'doomsday-e2e-db-'))
    : (options.dbDir ?? null);
  const databasePath =
    options.databasePath ?? path.join(dbDir as string, 'doomsday-e2e.sqlite');
  let ownsDbDir = options.ownsDbDir ?? createdTempDir;
  const tokenSecret = options.tokenSecret ?? DEFAULT_TOKEN_SECRET;
  const startupTimeoutMs = options.startupTimeoutMs ?? 15_000;

  let lastError: unknown;

  for (let attempt = 1; attempt <= 3; attempt++) {
    const port = await allocateFreePort('127.0.0.1');
    const baseUrl = `http://127.0.0.1:${port}`;

    // Strict environment sanitization for deterministic contract verification.
    const childEnv: NodeJS.ProcessEnv = { ...process.env };
    delete childEnv.TMDB_API_KEY;
    delete childEnv.TURSO_DATABASE_URL;
    delete childEnv.TURSO_AUTH_TOKEN;
    delete childEnv.RENDER;
    delete childEnv.RENDER_SERVICE_ID;
    delete childEnv.E2E_BASE_URL;

    childEnv.PORT = String(port);
    childEnv.HOST = '127.0.0.1';
    childEnv.DATABASE_PATH = databasePath;
    childEnv.STATIC_DIR = staticDir;
    childEnv.TOKEN_SECRET = tokenSecret;
    childEnv.CORS_ORIGIN = options.corsOrigin ?? '*';
    childEnv.NODE_ENV = 'test';

    if (options.envOverrides) {
      for (const [key, value] of Object.entries(options.envOverrides)) {
        childEnv[key] = value;
      }
    }
    if (options.unsetEnv) {
      for (const key of options.unsetEnv) {
        delete childEnv[key];
      }
    }

    let stdout = '';
    let stderr = '';

    const child = spawn(process.execPath, [serverEntry], {
      cwd: REPO_ROOT,
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    if (!child.pid) {
      throw new Error(`Failed to spawn server process: ${serverEntry}`);
    }
    const pid = child.pid;

    const record: ActiveServerRecord = { pid, dbDir, ownsDbDir };
    activeServers.add(record);

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout = appendBounded(stdout, chunk);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = appendBounded(stderr, chunk);
    });

    let crashedEarly = false;
    const crashPromise = new Promise<never>((_resolve, reject) => {
      child.once('error', (err) => {
        crashedEarly = true;
        reject(
          new Error(
            `Managed server failed to spawn (${serverEntry}): ${err.message}\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`,
          ),
        );
      });
      child.once('exit', (code, signal) => {
        crashedEarly = true;
        reject(
          new Error(
            `Managed server exited prematurely before becoming healthy (code=${String(code)}, signal=${String(signal)}).\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`,
          ),
        );
      });
    });
    // Prevent unhandled rejection if health succeeds first.
    crashPromise.catch(() => {});

    try {
      const health = await waitForHealth(baseUrl, startupTimeoutMs, { crashPromise });
      let stopped = false;

      const stop = async (stopOpts?: { keepDatabase?: boolean }): Promise<void> => {
        if (stopped) return;
        stopped = true;
        const keepDatabase = stopOpts?.keepDatabase ?? false;
        if (keepDatabase) {
          record.ownsDbDir = false;
          ownsDbDir = false;
        }
        await stopProcess(pid, 5_000, child);
        activeServers.delete(record);
        if (!keepDatabase && record.ownsDbDir && dbDir) {
          fs.rmSync(dbDir, { recursive: true, force: true });
        }
      };

      const restart = async (
        overrides?: Pick<SpawnServerOptions, 'envOverrides' | 'unsetEnv' | 'startupTimeoutMs'>,
      ): Promise<ManagedServer> => {
        const shouldTransferOwnership = ownsDbDir;
        await stop({ keepDatabase: true });
        return spawnManagedServer({
          databasePath,
          dbDir,
          ownsDbDir: shouldTransferOwnership,
          tokenSecret,
          corsOrigin: options.corsOrigin,
          envOverrides: overrides?.envOverrides ?? options.envOverrides,
          unsetEnv: overrides?.unsetEnv ?? options.unsetEnv,
          startupTimeoutMs: overrides?.startupTimeoutMs ?? startupTimeoutMs,
        });
      };

      return {
        baseUrl,
        port,
        pid,
        databasePath,
        dbDir,
        health,
        stop,
        restart,
        getLogs: () => ({ stdout, stderr }),
      };
    } catch (err) {
      lastError = err;
      await stopProcess(pid, 2_000, child);
      activeServers.delete(record);

      const combinedLogs = `${stdout}\n${stderr}\n${err instanceof Error ? err.message : String(err)}`;
      if (crashedEarly && /EADDRINUSE/i.test(combinedLogs) && attempt < 3) {
        continue;
      }

      if (ownsDbDir && dbDir) {
        fs.rmSync(dbDir, { recursive: true, force: true });
      }
      throw new Error(
        `${err instanceof Error ? err.message : String(err)}\n--- Server STDOUT ---\n${stdout}\n--- Server STDERR ---\n${stderr}`,
      );
    }
  }

  if (ownsDbDir && dbDir) {
    fs.rmSync(dbDir, { recursive: true, force: true });
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export const spawnIsolatedServer = spawnManagedServer;

/**
 * Acquires a rate-limit-isolated target server for 429 RATE_LIMITED PIN brute-force tests.
 * Uses a fresh local server instance whenever the local build artifact exists so exhausting
 * 5 attempts/min never contaminates shared-server tests on 127.0.0.1. Falls back gracefully
 * to the external E2E_BASE_URL when running against a remote deployment without skipping tests.
 */
export async function acquireRateLimitTarget(
  spawnFn: (opts?: SpawnServerOptions) => Promise<ManagedServer> = spawnIsolatedServer,
): Promise<RateLimitTarget> {
  if (canSpawnLocalServer()) {
    const srv = await spawnFn();
    return {
      baseUrl: srv.baseUrl,
      isIsolated: true,
      stop: () => srv.stop(),
    };
  }
  return {
    baseUrl: getResolvedBaseUrl(),
    isIsolated: false,
    stop: async () => {},
  };
}
