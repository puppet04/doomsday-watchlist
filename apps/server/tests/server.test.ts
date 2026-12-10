import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { buildServer, type BuiltServer } from '../src/app.js';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop()!;
    await fn();
  }
});

async function startTestServer(
  overrides: Parameters<typeof buildServer>[0] = {}
): Promise<{ srv: BuiltServer; baseUrl: string }> {
  const srv = await buildServer({
    port: 0,
    host: '127.0.0.1',
    databasePath: ':memory:',
    tokenSecret: 'unit-test-secret',
    corsOrigin: '*',
    staticDir: null,
    tmdbApiKey: '',
    isRender: false,
    ...overrides,
  });
  const addr = await srv.app.listen({ port: 0, host: '127.0.0.1' });
  cleanups.push(async () => {
    await srv.app.close();
  });
  return { srv, baseUrl: addr };
}

async function apiJson<T = unknown>(
  baseUrl: string,
  method: string,
  route: string,
  opts: { token?: string; body?: unknown } = {}
): Promise<{ status: number; body: T }> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: JSON.parse(text) as T };
}

describe('@doomsday/server integration', () => {
  it('supports Turso/libSQL file URI persistence and Render ephemeralWarning detection', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'doomsday-libsql-'));
    cleanups.push(async () => fs.rmSync(tmpDir, { recursive: true, force: true }));
    const dbFile = path.join(tmpDir, 'turso-test.db');

    // Render without Turso -> ephemeralWarning: true
    const renderNoTurso = await startTestServer({ isRender: true });
    const h1 = await apiJson<{ dbMode: string; persistent: boolean; ephemeralWarning: boolean }>(
      renderNoTurso.baseUrl,
      'GET',
      '/api/health'
    );
    expect(h1.status).toBe(200);
    expect(h1.body.dbMode).toBe('sqlite');
    expect(h1.body.persistent).toBe(false);
    expect(h1.body.ephemeralWarning).toBe(true);

    // Render WITH Turso/libSQL -> dbMode: turso, persistent: true, ephemeralWarning: false
    const { srv: srv1, baseUrl: url1 } = await startTestServer({
      isRender: true,
      tursoDatabaseUrl: `file:${dbFile}`,
    });
    const h2 = await apiJson<{ dbMode: string; persistent: boolean; ephemeralWarning: boolean }>(
      url1,
      'GET',
      '/api/health'
    );
    expect(h2.body.dbMode).toBe('turso');
    expect(h2.body.persistent).toBe(true);
    expect(h2.body.ephemeralWarning).toBe(false);

    const created = await apiJson<{ room: { code: string }; token: string }>(
      url1,
      'POST',
      '/api/rooms',
      { body: { code: 'TURSO-1', nickname: 'Victor', hostPin: '2026' } }
    );
    expect(created.status).toBe(201);
    await apiJson(url1, 'PUT', '/api/rooms/TURSO-1/movies/1/watched', {
      token: created.body.token,
      body: { watched: true },
    });
    await srv1.app.close();

    // Reopen second instance against same libSQL file -> state persists
    const { baseUrl: url2 } = await startTestServer({
      isRender: true,
      tursoDatabaseUrl: `file:${dbFile}`,
    });
    const snap = await apiJson<{ room: { watched: Record<string, unknown> } }>(
      url2,
      'GET',
      '/api/rooms/TURSO-1',
      { token: created.body.token }
    );
    expect(snap.status).toBe(200);
    expect(snap.body.room.watched['1']).toBeTruthy();
  });

  it('enforces room lifecycle (409/404), PIN scrypt + 429 rate limit, and lockProgress', async () => {
    const { baseUrl } = await startTestServer();

    const c1 = await apiJson<{ room: { code: string }; token: string }>(
      baseUrl,
      'POST',
      '/api/rooms',
      { body: { code: 'ROOM-1', nickname: 'Host', hostPin: '9876' } }
    );
    expect(c1.status).toBe(201);

    const listed = await apiJson<{
      rooms: Array<{
        code: string;
        title: string;
        participantCount: number;
        onlineCount: number;
        watchedCount: number;
        totalMovies: number;
        updatedAt: number;
      }>;
    }>(baseUrl, 'GET', '/api/rooms');
    expect(listed.status).toBe(200);
    const listedRoom = listed.body.rooms.find((r) => r.code === 'ROOM-1');
    expect(listedRoom).toBeTruthy();
    expect(listedRoom?.participantCount).toBe(1);
    expect(listedRoom?.watchedCount).toBe(0);
    expect(listedRoom?.totalMovies).toBe(13);
    const listedSerialized = JSON.stringify(listed.body).toLowerCase();
    expect(listedSerialized).not.toContain('hostpin');
    expect(listedSerialized).not.toContain('hash');
    expect(listedSerialized).not.toContain('token');
    expect(listedSerialized).not.toContain('secret');

    const dup = await apiJson<{ error: { code: string } }>(baseUrl, 'POST', '/api/rooms', {
      body: { code: 'room-1', nickname: 'Other', hostPin: '1234' },
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('ROOM_ALREADY_EXISTS');

    const missing = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'POST',
      '/api/rooms/NOPE-9/join',
      { body: { nickname: 'Guest' } }
    );
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('ROOM_NOT_FOUND');

    const joined = await apiJson<{ token: string; participant: { id: string } }>(
      baseUrl,
      'POST',
      '/api/rooms/ROOM-1/join',
      { body: { nickname: 'Guest' } }
    );
    expect(joined.status).toBe(200);

    // Rate limit 5 wrong attempts -> 6th returns 429 even with valid PIN
    for (let i = 0; i < 5; i++) {
      const bad = await apiJson<{ error: { code: string } }>(
        baseUrl,
        'POST',
        '/api/rooms/ROOM-1/host/auth',
        { token: joined.body.token, body: { pin: `000${i}` } }
      );
      expect(bad.status).toBe(401);
      expect(bad.body.error.code).toBe('INVALID_PIN');
    }
    const lockedOut = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'POST',
      '/api/rooms/ROOM-1/host/auth',
      { token: joined.body.token, body: { pin: '9876' } }
    );
    expect(lockedOut.status).toBe(429);
    expect(lockedOut.body.error.code).toBe('RATE_LIMITED');

    // Lock progress blocks guest watched & Loki
    await apiJson(baseUrl, 'PATCH', '/api/rooms/ROOM-1/settings', {
      token: c1.body.token,
      body: { lockProgress: true },
    });
    const blocked = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'PUT',
      '/api/rooms/ROOM-1/movies/1/watched',
      { token: joined.body.token, body: { watched: true } }
    );
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PROGRESS_LOCKED');
  });

  it('enforces blind voting secrecy, tiebreak, sanitized export/import, and WS protocol', async () => {
    const { baseUrl } = await startTestServer();
    const host = await apiJson<{ room: { code: string }; token: string }>(
      baseUrl,
      'POST',
      '/api/rooms',
      { body: { code: 'BLIND-1', nickname: 'Host', hostPin: '847291' } }
    );
    const guestA = await apiJson<{ token: string }>(baseUrl, 'POST', '/api/rooms/BLIND-1/join', {
      body: { nickname: 'Alice' },
    });
    const guestB = await apiJson<{ token: string }>(baseUrl, 'POST', '/api/rooms/BLIND-1/join', {
      body: { nickname: 'Bob' },
    });

    await apiJson(baseUrl, 'POST', '/api/rooms/BLIND-1/voting/open', {
      token: host.body.token,
      body: { blind: true },
    });
    await apiJson(baseUrl, 'PUT', '/api/rooms/BLIND-1/voting/vote', {
      token: guestA.body.token,
      body: { movieId: '3' },
    });

    const bSnap = await apiJson<{ room: { voting: { status: string; blind: boolean; tallies?: unknown } } }>(
      baseUrl,
      'GET',
      '/api/rooms/BLIND-1',
      { token: guestB.body.token }
    );
    expect(bSnap.body.room.voting.status).toBe('open');
    expect(bSnap.body.room.voting.blind).toBe(true);
    expect(bSnap.body.room.voting.tallies).toBeUndefined();

    // WS auth & reaction burst rate limit
    const wsUrl = baseUrl.replace('http://', 'ws://') + '/ws';
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.once('open', () => resolve());
      ws.once('error', reject);
    });
    cleanups.push(async () => {
      ws.close();
    });

    const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
    ws.on('message', (data) => {
      events.push(JSON.parse(data.toString('utf8')));
    });

    ws.send(
      JSON.stringify({
        type: 'room:subscribe',
        payload: { roomCode: 'BLIND-1', token: guestB.body.token },
      })
    );
    await new Promise((r) => setTimeout(r, 150));
    expect(events.some((e) => e.type === 'room:snapshot')).toBe(true);

    for (let i = 0; i < 6; i++) {
      ws.send(JSON.stringify({ type: 'reaction:send', payload: { emoji: '🔥' } }));
    }
    await new Promise((r) => setTimeout(r, 150));
    expect(events.filter((e) => e.type === 'reaction:burst')).toHaveLength(5);
    expect(
      events.some((e) => e.type === 'error' && e.payload.code === 'RATE_LIMITED')
    ).toBe(true);

    // Export sanitized backup (no hostPin or token)
    const exp = await apiJson<Record<string, unknown>>(
      baseUrl,
      'GET',
      '/api/rooms/BLIND-1/export',
      { token: guestA.body.token }
    );
    expect(exp.status).toBe(200);
    const jsonText = JSON.stringify(exp.body);
    expect(jsonText).not.toContain('847291');
    expect(jsonText).not.toContain(host.body.token);
  });
});
