import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createClient, type Client, type InValue } from '@libsql/client';
import { DEFAULT_TARGET_DATE, DOOMSDAY_CATALOG } from '@doomsday/shared';
import type { ServerConfig } from '../config.js';
import { SCHEMA_STATEMENTS } from './schema.js';

export type SqlParam = string | number | null | boolean;

export interface DbExecuteResult {
  changes: number;
}

export interface DbExecutor {
  queryAll<T = Record<string, unknown>>(sql: string, params?: readonly SqlParam[]): Promise<T[]>;
  queryOne<T = Record<string, unknown>>(
    sql: string,
    params?: readonly SqlParam[]
  ): Promise<T | undefined>;
  execute(sql: string, params?: readonly SqlParam[]): Promise<DbExecuteResult>;
}

export interface DbAdapter extends DbExecutor {
  readonly mode: 'sqlite' | 'turso';
  transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function normalizeParams(params: readonly SqlParam[] = []): InValue[] {
  return params.map((param) => {
    if (typeof param === 'boolean') {
      return param ? 1 : 0;
    }
    return param;
  });
}

function normalizeRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (typeof value === 'bigint') {
      out[key] = Number(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

class SqliteAdapter implements DbAdapter {
  readonly mode = 'sqlite' as const;
  private readonly db: Database.Database;
  private txQueue: Promise<unknown> = Promise.resolve();

  constructor(databasePath: string) {
    if (databasePath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(databasePath)), { recursive: true });
    }
    this.db = new Database(databasePath);
    if (databasePath !== ':memory:') {
      this.db.pragma('journal_mode = WAL');
    }
    this.db.pragma('foreign_keys = ON');
    this.db.pragma('busy_timeout = 5000');
  }

  private createExecutor(): DbExecutor {
    return {
      queryAll: async <T = Record<string, unknown>>(
        sql: string,
        params: readonly SqlParam[] = []
      ): Promise<T[]> => {
        const rows = this.db.prepare(sql).all(...normalizeParams(params)) as Record<
          string,
          unknown
        >[];
        return rows.map((row) => normalizeRow(row) as T);
      },
      queryOne: async <T = Record<string, unknown>>(
        sql: string,
        params: readonly SqlParam[] = []
      ): Promise<T | undefined> => {
        const row = this.db.prepare(sql).get(...normalizeParams(params)) as
          | Record<string, unknown>
          | undefined;
        return row ? (normalizeRow(row) as T) : undefined;
      },
      execute: async (sql: string, params: readonly SqlParam[] = []): Promise<DbExecuteResult> => {
        const info = this.db.prepare(sql).run(...normalizeParams(params));
        return { changes: Number(info.changes) };
      },
    };
  }

  async queryAll<T = Record<string, unknown>>(
    sql: string,
    params: readonly SqlParam[] = []
  ): Promise<T[]> {
    return this.createExecutor().queryAll<T>(sql, params);
  }

  async queryOne<T = Record<string, unknown>>(
    sql: string,
    params: readonly SqlParam[] = []
  ): Promise<T | undefined> {
    return this.createExecutor().queryOne<T>(sql, params);
  }

  async execute(sql: string, params: readonly SqlParam[] = []): Promise<DbExecuteResult> {
    return this.createExecutor().execute(sql, params);
  }

  async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(this.createExecutor());
        this.db.exec('COMMIT');
        return result;
      } catch (err) {
        try {
          this.db.exec('ROLLBACK');
        } catch {
          // Ignore rollback failure when connection already closed
        }
        throw err;
      }
    };

    const chained = this.txQueue.then(run, run);
    this.txQueue = chained.catch(() => {});
    return chained;
  }

  async close(): Promise<void> {
    this.db.close();
  }
}

class LibsqlAdapter implements DbAdapter {
  readonly mode = 'turso' as const;
  private readonly client: Client;

  constructor(url: string, authToken?: string) {
    this.client = createClient({
      url,
      ...(authToken ? { authToken } : {}),
    });
  }

  private wrapExecutor(runner: Pick<Client, 'execute'>): DbExecutor {
    return {
      queryAll: async <T = Record<string, unknown>>(
        sql: string,
        params: readonly SqlParam[] = []
      ): Promise<T[]> => {
        const res = await runner.execute({
          sql,
          args: normalizeParams(params),
        });
        return res.rows.map((row) => normalizeRow(row as unknown as Record<string, unknown>) as T);
      },
      queryOne: async <T = Record<string, unknown>>(
        sql: string,
        params: readonly SqlParam[] = []
      ): Promise<T | undefined> => {
        const res = await runner.execute({
          sql,
          args: normalizeParams(params),
        });
        const first = res.rows[0];
        return first
          ? (normalizeRow(first as unknown as Record<string, unknown>) as T)
          : undefined;
      },
      execute: async (sql: string, params: readonly SqlParam[] = []): Promise<DbExecuteResult> => {
        const res = await runner.execute({
          sql,
          args: normalizeParams(params),
        });
        return { changes: Number(res.rowsAffected ?? 0) };
      },
    };
  }

  async queryAll<T = Record<string, unknown>>(
    sql: string,
    params: readonly SqlParam[] = []
  ): Promise<T[]> {
    return this.wrapExecutor(this.client).queryAll<T>(sql, params);
  }

  async queryOne<T = Record<string, unknown>>(
    sql: string,
    params: readonly SqlParam[] = []
  ): Promise<T | undefined> {
    return this.wrapExecutor(this.client).queryOne<T>(sql, params);
  }

  async execute(sql: string, params: readonly SqlParam[] = []): Promise<DbExecuteResult> {
    return this.wrapExecutor(this.client).execute(sql, params);
  }

  async transaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    const tx = await this.client.transaction('write');
    try {
      const result = await fn(this.wrapExecutor(tx));
      await tx.commit();
      return result;
    } catch (err) {
      try {
        await tx.rollback();
      } catch {
        // Ignore rollback failure
      }
      throw err;
    }
  }

  async close(): Promise<void> {
    this.client.close();
  }
}

export async function createDbAdapter(config: Pick<ServerConfig, 'dbMode' | 'databasePath' | 'tursoDatabaseUrl' | 'tursoAuthToken'>): Promise<DbAdapter> {
  let adapter: DbAdapter;
  if (config.dbMode === 'turso') {
    adapter = new LibsqlAdapter(config.tursoDatabaseUrl, config.tursoAuthToken || undefined);
    await adapter.execute('PRAGMA foreign_keys = ON');
  } else {
    adapter = new SqliteAdapter(config.databasePath);
  }

  for (const stmt of SCHEMA_STATEMENTS) {
    await adapter.execute(stmt);
  }

  let migratedInviteColumn = false;
  try {
    await adapter.execute('ALTER TABLE rooms ADD COLUMN invite_key TEXT');
    migratedInviteColumn = true;
  } catch {
    // Column already exists on newly created or already-migrated databases
  }

  if (migratedInviteColumn) {
    const existingRooms = await adapter.queryAll<{ code: string }>(
      'SELECT code FROM rooms WHERE invite_key IS NULL'
    );
    for (const row of existingRooms) {
      const key = crypto.randomBytes(16).toString('base64url');
      await adapter.execute('UPDATE rooms SET invite_key = ? WHERE code = ?', [key, row.code]);
    }
  }

  await runLegacyMigrations(adapter);

  return adapter;
}

const LEGACY_ROOM_TITLE = 'Maratona Vingadores: Doomsday';
const NEXT_ROOM_TITLE = 'Maratona Vingadores: Secret Wars';
const LEGACY_TARGET_DATE = '2026-12-18T00:00:00-03:00';

async function runLegacyMigrations(adapter: DbAdapter): Promise<void> {
  const now = Date.now();

  // 1. Update legacy default title and countdown date on existing rooms without touching user-customized values.
  await adapter.execute(
    `UPDATE rooms
     SET title = CASE WHEN title = ? THEN ? ELSE title END,
         target_date = CASE WHEN target_date = ? THEN ? ELSE target_date END,
         version = version + 1,
         updated_at = ?
     WHERE title = ? OR target_date = ?`,
    [
      LEGACY_ROOM_TITLE,
      NEXT_ROOM_TITLE,
      LEGACY_TARGET_DATE,
      DEFAULT_TARGET_DATE,
      now,
      LEGACY_ROOM_TITLE,
      LEGACY_TARGET_DATE,
    ]
  );

  // 2. Append canonical entry #14 (Vingadores: Doomsday) to existing rooms that have #13 and lack #14.
  const doomsdayMovie = DOOMSDAY_CATALOG.find((m) => m.id === '14');
  if (!doomsdayMovie) return;

  const roomsNeedingDoomsday = await adapter.queryAll<{ room_code: string }>(
    `SELECT DISTINCT r1.room_code
     FROM room_movies r1
     WHERE r1.id = '13'
       AND NOT EXISTS (
         SELECT 1 FROM room_movies r2
         WHERE r2.room_code = r1.room_code AND r2.id = '14'
       )`
  );

  for (const row of roomsNeedingDoomsday) {
    await adapter.transaction(async (tx) => {
      const existing14 = await tx.queryOne<{ id: string }>(
        "SELECT id FROM room_movies WHERE room_code = ? AND id = '14'",
        [row.room_code]
      );
      if (existing14) return;

      const movie13 = await tx.queryOne<{ sort_index: number }>(
        "SELECT sort_index FROM room_movies WHERE room_code = ? AND id = '13'",
        [row.room_code]
      );
      const insertIndex = (movie13 ? Number(movie13.sort_index) : 12) + 1;

      await tx.execute(
        'UPDATE room_movies SET sort_index = sort_index + 1 WHERE room_code = ? AND sort_index >= ?',
        [row.room_code, insertIndex]
      );

      await tx.execute(
        `INSERT OR IGNORE INTO room_movies (
          room_code, id, order_str, title, short_title, year, minutes, short_minutes,
          is_loki, is_custom, universe, description, poster_url, tmdb_id, media_type,
          palette_json, icon, sort_index
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          row.room_code,
          doomsdayMovie.id,
          doomsdayMovie.order,
          doomsdayMovie.title,
          doomsdayMovie.shortTitle,
          doomsdayMovie.year,
          doomsdayMovie.minutes,
          doomsdayMovie.shortMinutes ?? null,
          doomsdayMovie.isLoki ? 1 : 0,
          doomsdayMovie.isCustom ? 1 : 0,
          doomsdayMovie.universe,
          doomsdayMovie.description,
          doomsdayMovie.posterUrl ?? null,
          doomsdayMovie.tmdbId ?? null,
          doomsdayMovie.mediaType ?? null,
          JSON.stringify(doomsdayMovie.palette),
          doomsdayMovie.icon,
          insertIndex,
        ]
      );

      await tx.execute('UPDATE rooms SET version = version + 1, updated_at = ? WHERE code = ?', [
        now,
        row.room_code,
      ]);
    });
  }
}
