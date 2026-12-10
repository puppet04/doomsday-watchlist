import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DbMode } from '@doomsday/shared';

const SRC_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SRC_DIR, '../../..');
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

export interface ServerConfig {
  port: number;
  host: string;
  databasePath: string;
  tursoDatabaseUrl: string;
  tursoAuthToken: string;
  tokenSecret: string;
  corsOrigin: string;
  staticDir: string | null;
  tmdbApiKey: string;
  isRender: boolean;
  dbMode: DbMode;
  persistent: boolean;
  ephemeralWarning: boolean;
}

export interface ServerConfigOverrides {
  port?: number;
  host?: string;
  databasePath?: string;
  tursoDatabaseUrl?: string;
  tursoAuthToken?: string;
  tokenSecret?: string;
  corsOrigin?: string;
  staticDir?: string | null;
  tmdbApiKey?: string;
  isRender?: boolean;
}

function resolveTokenSecret(
  explicit: string | undefined,
  tursoAuthToken: string,
  databasePath: string,
  isRender: boolean
): string {
  if (explicit && explicit.trim().length > 0) {
    return explicit.trim();
  }
  if (tursoAuthToken.length > 0) {
    return crypto
      .createHmac('sha256', 'doomsday-session-hmac-v1')
      .update(tursoAuthToken)
      .digest('hex');
  }
  if (isRender || databasePath === ':memory:') {
    return EPHEMERAL_FALLBACK_SECRET;
  }
  try {
    const resolvedDb = path.resolve(databasePath);
    const secretPath = path.join(path.dirname(resolvedDb), '.doomsday-token-secret');
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (existing.length >= 32) {
        return existing;
      }
    }
    fs.mkdirSync(path.dirname(secretPath), { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, `${generated}\n`, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return EPHEMERAL_FALLBACK_SECRET;
  }
}

function resolveDefaultStaticDir(): string | null {
  const candidate = path.join(REPO_ROOT, 'apps', 'web', 'dist');
  if (fs.existsSync(path.join(candidate, 'index.html'))) {
    return candidate;
  }
  return null;
}

export function loadConfig(overrides: ServerConfigOverrides = {}): ServerConfig {
  const rawPort = overrides.port ?? Number.parseInt(process.env.PORT ?? '3000', 10);
  const port = Number.isFinite(rawPort) && rawPort >= 0 ? rawPort : 3000;
  const host = (overrides.host ?? process.env.HOST ?? '0.0.0.0').trim() || '0.0.0.0';
  const databasePath =
    (overrides.databasePath ?? process.env.DATABASE_PATH ?? './data/doomsday.sqlite').trim() ||
    './data/doomsday.sqlite';

  const tursoDatabaseUrl = (overrides.tursoDatabaseUrl ?? process.env.TURSO_DATABASE_URL ?? '').trim();
  const tursoAuthToken = (overrides.tursoAuthToken ?? process.env.TURSO_AUTH_TOKEN ?? '').trim();
  const isRender = overrides.isRender ?? process.env.RENDER === 'true';
  const tokenSecret = resolveTokenSecret(
    overrides.tokenSecret ?? process.env.TOKEN_SECRET,
    tursoAuthToken,
    databasePath,
    isRender
  );
  const corsOrigin =
    (overrides.corsOrigin ?? process.env.CORS_ORIGIN ?? 'http://localhost:5173,https://puppet04.github.io').trim() ||
    'http://localhost:5173,https://puppet04.github.io';

  let staticDir: string | null;
  if (overrides.staticDir !== undefined) {
    staticDir = overrides.staticDir;
  } else if (process.env.STATIC_DIR && process.env.STATIC_DIR.trim().length > 0) {
    const resolved = path.resolve(process.env.STATIC_DIR.trim());
    staticDir = fs.existsSync(path.join(resolved, 'index.html')) ? resolved : null;
  } else {
    staticDir = resolveDefaultStaticDir();
  }

  const tmdbApiKey = (overrides.tmdbApiKey ?? process.env.TMDB_API_KEY ?? '').trim();

  const dbMode: DbMode = tursoDatabaseUrl.length > 0 ? 'turso' : 'sqlite';
  const ephemeralWarning =
    (isRender && dbMode !== 'turso') || (dbMode === 'sqlite' && databasePath === ':memory:');
  const persistent = !ephemeralWarning;

  return {
    port,
    host,
    databasePath,
    tursoDatabaseUrl,
    tursoAuthToken,
    tokenSecret,
    corsOrigin,
    staticDir,
    tmdbApiKey,
    isRender,
    dbMode,
    persistent,
    ephemeralWarning,
  };
}
