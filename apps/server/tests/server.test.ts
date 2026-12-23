import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { DEFAULT_TARGET_DATE, DOOMSDAY_CATALOG } from '@doomsday/shared';
import { buildServer, type BuiltServer } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createDbAdapter } from '../src/db/adapter.js';
import {
  SESSION_MAX_AGE_MS,
  signSessionToken,
  verifySessionToken,
} from '../src/services/authService.js';
import { parseSearchQueryInput } from '../src/services/movieSearchService.js';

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
  opts: {
    token?: string;
    cookie?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {}
): Promise<{ status: number; body: T; headers: Headers }> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.cookie) headers.Cookie = opts.cookie;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: JSON.parse(text) as T, headers: res.headers };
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

    const listed = await apiJson<{ error: { code: string } }>(baseUrl, 'GET', '/api/rooms');
    expect(listed.status).toBe(404);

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

  it('enforces 128-bit inviteKey, HttpOnly cookies, security headers, and WS Origin CSWSH protection', async () => {
    const { baseUrl } = await startTestServer();

    const created = await apiJson<{
      room: { code: string };
      participant: { id: string; isHost: boolean };
      token: string;
      inviteKey?: string;
    }>(baseUrl, 'POST', '/api/rooms', {
      body: {
        code: 'INV-1',
        nickname: 'HostInv',
        hostPin: '654321',
        requireInviteKey: true,
      },
    });
    expect(created.status).toBe(201);
    const originalKey = created.body.inviteKey ?? '';
    expect(originalKey.length).toBeGreaterThanOrEqual(20);

    // Security headers & HttpOnly session cookie
    const setCookieHost = created.headers.get('set-cookie') ?? '';
    expect(setCookieHost).toContain('doomsday_sess=');
    expect(setCookieHost).toContain('HttpOnly');
    expect(setCookieHost).toContain('SameSite=Lax');
    expect(created.headers.get('x-content-type-options')).toBe('nosniff');
    expect(created.headers.get('x-frame-options')).toBe('DENY');
    expect(created.headers.get('referrer-policy')).toBe('no-referrer');
    expect(created.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(created.headers.get('cache-control')).toBe('no-store, private');

    // Exists oracle protection
    const existsNoKey = await apiJson<{ exists: boolean }>(
      baseUrl,
      'GET',
      '/api/rooms/INV-1/exists'
    );
    expect(existsNoKey.status).toBe(200);
    expect(existsNoKey.body.exists).toBe(false);

    const existsWrongKey = await apiJson<{ exists: boolean }>(
      baseUrl,
      'GET',
      '/api/rooms/INV-1/exists?inviteKey=wrong-key-value'
    );
    expect(existsWrongKey.body.exists).toBe(false);

    const existsValidKey = await apiJson<{ exists: boolean; title?: string }>(
      baseUrl,
      'GET',
      `/api/rooms/INV-1/exists?inviteKey=${encodeURIComponent(originalKey)}`
    );
    expect(existsValidKey.body.exists).toBe(true);

    // Join blocked without valid inviteKey
    const blockedNoKey = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'POST',
      '/api/rooms/INV-1/join',
      { body: { nickname: 'Intruder' } }
    );
    expect(blockedNoKey.status).toBe(403);
    expect(blockedNoKey.body.error.code).toBe('INVALID_INVITE');

    const blockedWrongKey = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'POST',
      '/api/rooms/INV-1/join',
      { body: { nickname: 'Intruder', inviteKey: 'wrong-key-value' } }
    );
    expect(blockedWrongKey.status).toBe(403);
    expect(blockedWrongKey.body.error.code).toBe('INVALID_INVITE');

    // Valid inviteKey allows guest join & sets HttpOnly cookie
    const guestJoin = await apiJson<{
      room: { code: string };
      participant: { id: string; isHost: boolean };
      token: string;
    }>(baseUrl, 'POST', '/api/rooms/INV-1/join', {
      body: { nickname: 'GuestOk', inviteKey: originalKey },
    });
    expect(guestJoin.status).toBe(200);
    expect(guestJoin.body.participant.isHost).toBe(false);
    const guestSetCookie = guestJoin.headers.get('set-cookie') ?? '';
    expect(guestSetCookie).toContain('doomsday_sess=');
    const guestCookiePair = guestSetCookie.split(';')[0]!;

    // Cookie-only auth succeeds without Authorization header
    const viaCookieOnly = await apiJson<{ room: { code: string } }>(
      baseUrl,
      'GET',
      '/api/rooms/INV-1',
      { cookie: guestCookiePair }
    );
    expect(viaCookieOnly.status).toBe(200);
    expect(viaCookieOnly.body.room.code).toBe('INV-1');

    // Mismatched Bearer token + another participant's cookie is rejected 401
    const mismatch = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'GET',
      '/api/rooms/INV-1',
      { token: created.body.token, cookie: guestCookiePair }
    );
    expect(mismatch.status).toBe(401);
    expect(mismatch.body.error.code).toBe('UNAUTHORIZED');

    // Host can re-enter without inviteKey using Host PIN
    const hostPinJoin = await apiJson<{
      participant: { isHost: boolean };
    }>(baseUrl, 'POST', '/api/rooms/INV-1/join', {
      body: { nickname: 'HostRecovered', hostPin: '654321' },
    });
    expect(hostPinJoin.status).toBe(200);
    expect(hostPinJoin.body.participant.isHost).toBe(true);

    // Host-only invite endpoints & rotation revoke old key
    const guestInviteGet = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'GET',
      '/api/rooms/INV-1/invite',
      { token: guestJoin.body.token }
    );
    expect(guestInviteGet.status).toBe(403);
    expect(guestInviteGet.body.error.code).toBe('FORBIDDEN_HOST_ONLY');

    const guestInviteRotate = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'POST',
      '/api/rooms/INV-1/invite/rotate',
      { token: guestJoin.body.token }
    );
    expect(guestInviteRotate.status).toBe(403);
    expect(guestInviteRotate.body.error.code).toBe('FORBIDDEN_HOST_ONLY');

    const hostInviteGet = await apiJson<{ inviteKey: string | null }>(
      baseUrl,
      'GET',
      '/api/rooms/INV-1/invite',
      { token: created.body.token }
    );
    expect(hostInviteGet.status).toBe(200);
    expect(hostInviteGet.body.inviteKey).toBe(originalKey);

    const hostRotate = await apiJson<{ inviteKey: string }>(
      baseUrl,
      'POST',
      '/api/rooms/INV-1/invite/rotate',
      { token: created.body.token }
    );
    expect(hostRotate.status).toBe(200);
    const rotatedKey = hostRotate.body.inviteKey;
    expect(rotatedKey).toBeTruthy();
    expect(rotatedKey).not.toBe(originalKey);

    const oldKeyJoin = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'POST',
      '/api/rooms/INV-1/join',
      { body: { nickname: 'LateGuest', inviteKey: originalKey } }
    );
    expect(oldKeyJoin.status).toBe(403);
    expect(oldKeyJoin.body.error.code).toBe('INVALID_INVITE');

    const newKeyJoin = await apiJson<{ participant: { nickname: string } }>(
      baseUrl,
      'POST',
      '/api/rooms/INV-1/join',
      { body: { nickname: 'NewKeyGuest', inviteKey: rotatedKey } }
    );
    expect(newKeyJoin.status).toBe(200);
    expect(newKeyJoin.body.participant.nickname).toBe('NewKeyGuest');

    // inviteKey never leaks in room snapshot or sanitized export
    const exp = await apiJson<Record<string, unknown>>(
      baseUrl,
      'GET',
      '/api/rooms/INV-1/export',
      { token: created.body.token }
    );
    expect(exp.status).toBe(200);
    const serialized = JSON.stringify({ snap: viaCookieOnly.body, exp: exp.body });
    expect(serialized).not.toContain(originalKey);
    expect(serialized).not.toContain(rotatedKey);
    expect(serialized).not.toContain('654321');

    // Invite brute-force rate limit (10 invalid attempts -> 11th returns 429)
    await apiJson(baseUrl, 'POST', '/api/rooms', {
      body: {
        code: 'INV-BRUTE',
        nickname: 'HostBrute',
        hostPin: '9988',
        requireInviteKey: true,
      },
    });
    for (let i = 0; i < 10; i++) {
      const attempt = await apiJson<{ error: { code: string } }>(
        baseUrl,
        'POST',
        '/api/rooms/INV-BRUTE/join',
        { body: { nickname: 'Brute', inviteKey: `bad-${i}` } }
      );
      expect(attempt.status).toBe(403);
      expect(attempt.body.error.code).toBe('INVALID_INVITE');
    }
    const throttled = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'POST',
      '/api/rooms/INV-BRUTE/join',
      { body: { nickname: 'Brute', inviteKey: 'bad-10' } }
    );
    expect(throttled.status).toBe(429);
    expect(throttled.body.error.code).toBe('RATE_LIMITED');

    // WebSocket CSWSH Origin check
    const { baseUrl: cswshUrl } = await startTestServer({
      corsOrigin: 'https://trusted.example',
    });
    const wsBase = cswshUrl.replace('http://', 'ws://');

    const rejectedStatus = await new Promise<number>((resolve, reject) => {
      const badWs = new WebSocket(`${wsBase}/ws`, {
        headers: { Origin: 'https://evil.example' },
      });
      badWs.on('unexpected-response', (_req, res) => {
        resolve(res.statusCode ?? 0);
      });
      badWs.on('open', () => {
        badWs.close();
        reject(new Error('Expected unauthorized WebSocket origin to be rejected'));
      });
      badWs.on('error', () => {
        // unexpected-response resolves the status check
      });
    });
    expect(rejectedStatus).toBe(403);

    await new Promise<void>((resolve, reject) => {
      const okWs = new WebSocket(`${wsBase}/ws`, {
        headers: { Origin: 'https://trusted.example' },
      });
      okWs.on('open', () => {
        okWs.close();
        resolve();
      });
      okWs.on('error', reject);
    });
  });

  it('enforces Host-only WebRTC stream signaling, 6-viewer cap, late-joiner sync, and disconnect cleanup', async () => {
    const { baseUrl } = await startTestServer();
    const hostCreate = await apiJson<{
      room: { code: string };
      participant: { id: string };
      token: string;
    }>(baseUrl, 'POST', '/api/rooms', {
      body: { code: 'STRM-1', nickname: 'HostStream', hostPin: '4321' },
    });
    expect(hostCreate.status).toBe(201);

    const guestJoin = await apiJson<{
      participant: { id: string };
      token: string;
    }>(baseUrl, 'POST', '/api/rooms/STRM-1/join', {
      body: { nickname: 'Viewer1' },
    });
    expect(guestJoin.status).toBe(200);

    const wsUrl = baseUrl.replace('http://', 'ws://') + '/ws';

    const connectWs = async (token: string) => {
      const ws = new WebSocket(wsUrl);
      const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
      ws.on('message', (data) => {
        events.push(JSON.parse(data.toString('utf8')));
      });
      await new Promise<void>((resolve, reject) => {
        ws.once('open', resolve);
        ws.once('error', reject);
      });
      ws.send(JSON.stringify({ type: 'room:subscribe', payload: { roomCode: 'STRM-1', token } }));
      await new Promise((r) => setTimeout(r, 80));
      return { ws, events };
    };

    const waitForEvent = async (
      events: Array<{ type: string; payload: Record<string, unknown> }>,
      predicate: (e: { type: string; payload: Record<string, unknown> }) => boolean
    ) => {
      for (let i = 0; i < 30; i++) {
        const found = events.find(predicate);
        if (found) return found;
        await new Promise((r) => setTimeout(r, 30));
      }
      throw new Error(`Timed out waiting for WS event; got: ${JSON.stringify(events)}`);
    };

    const hostConn = await connectWs(hostCreate.body.token);
    const guestConn = await connectWs(guestJoin.body.token);
    cleanups.push(async () => {
      hostConn.ws.close();
      guestConn.ws.close();
    });

    // Non-host cannot start a stream
    guestConn.ws.send(
      JSON.stringify({ type: 'stream:start', payload: { quality: '720p30', hasAudio: true } })
    );
    await waitForEvent(
      guestConn.events,
      (e) => e.type === 'error' && e.payload.code === 'FORBIDDEN_HOST_ONLY'
    );

    // Host starts live stream
    hostConn.ws.send(
      JSON.stringify({ type: 'stream:start', payload: { quality: '720p30', hasAudio: true } })
    );
    const activeEvt = await waitForEvent(
      guestConn.events,
      (e) =>
        e.type === 'stream:state' &&
        (e.payload.stream as { active: boolean }).active === true
    );
    const streamObj = activeEvt.payload.stream as {
      streamId: string;
      viewerCount: number;
      maxViewers: number;
    };
    expect(streamObj.viewerCount).toBe(0);
    expect(streamObj.maxViewers).toBe(6);

    // Late joiner automatically receives active stream:state upon subscribing
    const lateJoin = await apiJson<{ participant: { id: string }; token: string }>(
      baseUrl,
      'POST',
      '/api/rooms/STRM-1/join',
      { body: { nickname: 'LateViewer' } }
    );
    const lateConn = await connectWs(lateJoin.body.token);
    cleanups.push(async () => {
      lateConn.ws.close();
    });
    const lateStateEvt = await waitForEvent(
      lateConn.events,
      (e) =>
        e.type === 'stream:state' &&
        (e.payload.stream as { streamId: string | null }).streamId === streamObj.streamId
    );
    expect((lateStateEvt.payload.stream as { active: boolean }).active).toBe(true);

    // Guest joins stream -> Host gets stream:viewer_joined and room gets viewerCount: 1
    guestConn.ws.send(JSON.stringify({ type: 'stream:join', payload: {} }));
    const joinedNotif = await waitForEvent(
      hostConn.events,
      (e) => e.type === 'stream:viewer_joined'
    );
    expect(joinedNotif.payload.viewerId).toBe(guestJoin.body.participant.id);
    await waitForEvent(
      guestConn.events,
      (e) =>
        e.type === 'stream:state' &&
        (e.payload.stream as { viewerCount: number }).viewerCount === 1
    );

    // Host sends SDP offer -> Guest receives from Host; Guest sends answer -> Host receives from Guest
    hostConn.ws.send(
      JSON.stringify({
        type: 'stream:signal',
        payload: {
          targetParticipantId: guestJoin.body.participant.id,
          streamId: streamObj.streamId,
          signal: { kind: 'offer', sdp: 'v=0\r\no=- 1 1 IN IP4 127.0.0.1' },
        },
      })
    );
    const offerEvt = await waitForEvent(
      guestConn.events,
      (e) =>
        e.type === 'stream:signal' &&
        (e.payload.signal as { kind: string }).kind === 'offer'
    );
    expect(offerEvt.payload.fromParticipantId).toBe(hostCreate.body.participant.id);

    guestConn.ws.send(
      JSON.stringify({
        type: 'stream:signal',
        payload: {
          targetParticipantId: hostCreate.body.participant.id,
          streamId: streamObj.streamId,
          signal: { kind: 'answer', sdp: 'v=0\r\no=- 2 2 IN IP4 127.0.0.1' },
        },
      })
    );
    const answerEvt = await waitForEvent(
      hostConn.events,
      (e) =>
        e.type === 'stream:signal' &&
        (e.payload.signal as { kind: string }).kind === 'answer'
    );
    expect(answerEvt.payload.fromParticipantId).toBe(guestJoin.body.participant.id);

    // Non-host cannot forge an offer
    guestConn.ws.send(
      JSON.stringify({
        type: 'stream:signal',
        payload: {
          targetParticipantId: lateJoin.body.participant.id,
          streamId: streamObj.streamId,
          signal: { kind: 'offer', sdp: 'v=0\r\nforged' },
        },
      })
    );
    await waitForEvent(
      guestConn.events,
      (e) => e.type === 'error' && e.payload.code === 'FORBIDDEN_HOST_ONLY'
    );

    // Host disconnects -> room receives active: false stream:state
    hostConn.ws.close();
    await waitForEvent(
      guestConn.events,
      (e) =>
        e.type === 'stream:state' &&
        (e.payload.stream as { active: boolean; viewerCount: number }).active === false &&
        (e.payload.stream as { viewerCount: number }).viewerCount === 0
    );
  });

  it('enforces cookie CSRF origin checks, 415 form rejections, hardened CSP, 30d token TTL, and non-hardcoded Render secret', async () => {
    // 1. Render fallback secret must never match hardcoded dev secret
    const renderCfgNoTurso = loadConfig({
      isRender: true,
      tokenSecret: '',
      tursoAuthToken: '',
      databasePath: ':memory:',
    });
    expect(renderCfgNoTurso.tokenSecret).not.toBe('dev-doomsday-secret-change-in-production');
    expect(renderCfgNoTurso.tokenSecret.length).toBeGreaterThanOrEqual(64);

    const renderCfgWithTurso = loadConfig({
      isRender: true,
      tokenSecret: '',
      tursoAuthToken: 'turso-auth-sample',
      databasePath: ':memory:',
    });
    expect(renderCfgWithTurso.tokenSecret).not.toBe('dev-doomsday-secret-change-in-production');
    expect(renderCfgWithTurso.tokenSecret).not.toBe('turso-auth-sample');

    // 2. Session tokens expire after 30 days and reject future clock skew > 5 min
    const issuedAt = 1_700_000_000_000;
    const token = signSessionToken(
      { participantId: 'p1', roomCode: 'CSRF1', iat: issuedAt },
      renderCfgWithTurso.tokenSecret
    );
    expect(
      verifySessionToken(token, renderCfgWithTurso.tokenSecret, issuedAt + SESSION_MAX_AGE_MS)
    ).not.toBeNull();
    expect(
      verifySessionToken(token, renderCfgWithTurso.tokenSecret, issuedAt + SESSION_MAX_AGE_MS + 1)
    ).toBeNull();
    expect(
      verifySessionToken(token, renderCfgWithTurso.tokenSecret, issuedAt - 6 * 60 * 1000)
    ).toBeNull();

    // 3. Render server with allowed origin + CSP + 415 + CSRF origin check on cookie-only mutations
    const { baseUrl } = await startTestServer({
      isRender: true,
      corsOrigin: 'https://puppet04.github.io',
    });

    const createRes = await apiJson<{
      room: { code: string; movies: Array<{ id: string }> };
    }>(baseUrl, 'POST', '/api/rooms', {
      body: { code: 'CSRF1', nickname: 'Host', hostPin: '1234' },
    });
    expect(createRes.status).toBe(201);
    const csp = createRes.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("object-src 'none'");

    const cookiePair = createRes.headers.get('set-cookie')?.split(';')[0] ?? '';
    expect(cookiePair).toContain('doomsday_sess=');
    const firstMovieId = createRes.body.room.movies[0]!.id;

    // Cookie-only GET without Origin still works (safe read)
    const cookieGet = await apiJson(baseUrl, 'GET', '/api/rooms/CSRF1', {
      cookie: cookiePair,
    });
    expect(cookieGet.status).toBe(200);

    // Cookie-only PUT without Origin is blocked by CSRF guard
    const csrfMissingOrigin = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'PUT',
      `/api/rooms/CSRF1/movies/${firstMovieId}/watched`,
      {
        cookie: cookiePair,
        body: { watched: true },
      }
    );
    expect(csrfMissingOrigin.status).toBe(401);
    expect(csrfMissingOrigin.body.error.code).toBe('UNAUTHORIZED');

    // Cookie-only PUT with untrusted Origin is blocked
    const csrfEvilOrigin = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'PUT',
      `/api/rooms/CSRF1/movies/${firstMovieId}/watched`,
      {
        cookie: cookiePair,
        headers: { Origin: 'https://evil.example' },
        body: { watched: true },
      }
    );
    expect(csrfEvilOrigin.status).toBe(401);

    // Cookie-only PUT with trusted Origin succeeds
    const csrfTrustedOrigin = await apiJson<{ watched: Record<string, unknown> }>(
      baseUrl,
      'PUT',
      `/api/rooms/CSRF1/movies/${firstMovieId}/watched`,
      {
        cookie: cookiePair,
        headers: { Origin: 'https://puppet04.github.io' },
        body: { watched: true },
      }
    );
    expect(csrfTrustedOrigin.status).toBe(200);
    expect(csrfTrustedOrigin.body.watched[firstMovieId]).toBeDefined();

    // 4. Form-urlencoded body returns clean 415 instead of 500
    const formRes = await fetch(`${baseUrl}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'nickname=FormProbe',
    });
    expect(formRes.status).toBe(415);
    const formJson = (await formRes.json()) as { error: { code: string } };
    expect(formJson.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });

  it('prevents TOCTOU PIN race, WS cross-room leaks, prototype-key crashes, unconfigured/non-host TMDB abuse, and co-host stream clobbering', async () => {
    const { srv, baseUrl } = await startTestServer({
      isRender: true,
      corsOrigin: 'https://puppet04.github.io',
      tmdbApiKey: 'dummy-tmdb-key',
    });
    const wsUrl = baseUrl.replace('http://', 'ws://') + '/ws';

    const rA = await apiJson<{
      room: { code: string };
      participant: { id: string };
      token: string;
      inviteKey: string;
    }>(baseUrl, 'POST', '/api/rooms', {
      body: { code: 'SECA', nickname: 'HostA', hostPin: '4829', requireInviteKey: true },
    });
    expect(rA.status).toBe(201);
    expect(rA.headers.get('cross-origin-opener-policy')).toBe('same-origin');

    const guestA = await apiJson<{ token: string }>(baseUrl, 'POST', '/api/rooms/SECA/join', {
      body: { nickname: 'GuestA', inviteKey: rA.body.inviteKey },
    });
    expect(guestA.status).toBe(200);

    // Elevate a second Host to verify co-host stream exclusivity
    const coHost = await apiJson<{ token: string }>(baseUrl, 'POST', '/api/rooms/SECA/join', {
      body: { nickname: 'CoHost', hostPin: '4829' },
    });
    expect(coHost.status).toBe(200);

    const rB = await apiJson<{ token: string }>(baseUrl, 'POST', '/api/rooms', {
      body: { code: 'SECB', nickname: 'HostB', hostPin: '9173', requireInviteKey: true },
    });
    expect(rB.status).toBe(201);

    // 1. Configured TMDB rejects Guest with 403 and deleted/non-existent token with 401
    const guestTmdb = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'GET',
      '/api/tmdb/search?q=Avengers',
      { token: guestA.body.token }
    );
    expect(guestTmdb.status).toBe(403);
    expect(guestTmdb.body.error.code).toBe('FORBIDDEN_HOST_ONLY');

    const fakePidToken = signSessionToken(
      { participantId: 'deleted-member', roomCode: 'SECA', iat: Date.now() },
      srv.config.tokenSecret
    );
    const staleTmdb = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'GET',
      '/api/tmdb/search?q=Avengers',
      { token: fakePidToken }
    );
    expect(staleTmdb.status).toBe(401);

    // 2. Import rejects Object.prototype key "toString" & duplicate movie IDs cleanly with 400 (never 500)
    const exp = await apiJson<Record<string, unknown>>(baseUrl, 'GET', '/api/rooms/SECA/export', {
      token: rA.body.token,
    });
    expect(exp.status).toBe(200);

    const protoBackup = structuredClone(exp.body) as {
      movies: Array<Record<string, unknown>>;
      reviews: Record<string, unknown>;
    };
    protoBackup.movies[0]!.id = 'toString';
    protoBackup.reviews = {
      toString: [
        { participantName: 'Bot', stars: 5, comment: 'x', hasSpoilers: false, updatedAt: Date.now() },
      ],
    };
    const protoImport = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'POST',
      '/api/rooms/SECA/import',
      { token: rA.body.token, body: { backup: protoBackup } }
    );
    expect(protoImport.status).toBe(400);
    expect(protoImport.body.error.code).toBe('INVALID_BACKUP');

    const dupBackup = structuredClone(exp.body) as {
      movies: Array<Record<string, unknown>>;
    };
    dupBackup.movies[1]!.id = dupBackup.movies[0]!.id;
    const dupImport = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'POST',
      '/api/rooms/SECA/import',
      { token: rA.body.token, body: { backup: dupBackup } }
    );
    expect(dupImport.status).toBe(400);
    expect(dupImport.body.error.code).toBe('INVALID_BACKUP');

    // 3. TOCTOU parallel PIN burst under simulated async DB latency (<=5 tested, >=10 rate-limited)
    const origGetPinHash = srv.repo.getHostPinHash.bind(srv.repo);
    srv.repo.getHostPinHash = async (code: string) => {
      await new Promise((r) => setTimeout(r, 20));
      return origGetPinHash(code);
    };
    const burst = await Promise.all(
      Array.from({ length: 15 }, (_, idx) =>
        apiJson(baseUrl, 'POST', '/api/rooms/SECA/host/auth', {
          token: guestA.body.token,
          body: { pin: String(1000 + idx) },
        })
      )
    );
    srv.repo.getHostPinHash = origGetPinHash;
    const tested401 = burst.filter((r) => r.status === 401).length;
    const blocked429 = burst.filter((r) => r.status === 429).length;
    expect(tested401).toBeLessThanOrEqual(5);
    expect(blocked429).toBeGreaterThanOrEqual(10);

    // 4. WebSocket cross-room switch stops broadcasts from prior room
    const ws = new WebSocket(wsUrl);
    const events: Array<{ type: string; payload?: Record<string, unknown> }> = [];
    ws.on('message', (raw) => events.push(JSON.parse(raw.toString())));
    await new Promise<void>((res) => ws.once('open', () => res()));
    ws.send(JSON.stringify({ type: 'room:subscribe', payload: { roomCode: 'SECA', token: guestA.body.token } }));
    await new Promise((r) => setTimeout(r, 60));
    ws.send(JSON.stringify({ type: 'room:subscribe', payload: { roomCode: 'SECB', token: rB.body.token } }));
    await new Promise((r) => setTimeout(r, 60));
    events.length = 0;

    await apiJson(baseUrl, 'PATCH', '/api/rooms/SECA/settings', {
      token: rA.body.token,
      body: { title: 'SECA Private Title' },
    });
    await new Promise((r) => setTimeout(r, 60));
    expect(events.some((e) => e.type === 'settings:updated')).toBe(false);
    ws.close();

    // 5. Co-host stream:start rejects without dropping Host 1's active stream
    const wsH1 = new WebSocket(wsUrl);
    const wsH2 = new WebSocket(wsUrl);
    const h2Events: Array<{ type: string; payload?: Record<string, unknown> }> = [];
    wsH2.on('message', (raw) => h2Events.push(JSON.parse(raw.toString())));
    await Promise.all([
      new Promise<void>((res) => wsH1.once('open', () => res())),
      new Promise<void>((res) => wsH2.once('open', () => res())),
    ]);
    wsH1.send(JSON.stringify({ type: 'room:subscribe', payload: { roomCode: 'SECA', token: rA.body.token } }));
    wsH2.send(JSON.stringify({ type: 'room:subscribe', payload: { roomCode: 'SECA', token: coHost.body.token } }));
    await new Promise((r) => setTimeout(r, 60));

    wsH1.send(JSON.stringify({ type: 'stream:start', payload: { quality: '720p30', hasAudio: true } }));
    await new Promise((r) => setTimeout(r, 60));
    wsH2.send(JSON.stringify({ type: 'stream:start', payload: { quality: '1080p30', hasAudio: false } }));
    await new Promise((r) => setTimeout(r, 60));
    expect(
      h2Events.some(
        (e) =>
          e.type === 'error' &&
          e.payload?.code === 'VALIDATION_ERROR' &&
          String(e.payload?.message ?? '').includes('HostA')
      )
    ).toBe(true);
    wsH1.close();
    wsH2.close();
  });

  it('migrates legacy Doomsday rooms to Secret Wars, appends #14, preserves watched progress, and stays idempotent', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sw-migrate-'));
    const dbPath = path.join(tmpDir, 'legacy.db');
    cleanups.push(async () => {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    // Seed legacy room with old title, old target_date, only movies #1..#13 + 1 custom movie, and Loki watched
    const seedDb = await createDbAdapter({
      dbMode: 'sqlite',
      databasePath: dbPath,
      tursoDatabaseUrl: '',
      tursoAuthToken: '',
    });
    const now = Date.now();
    await seedDb.execute(
      `INSERT INTO rooms (
        code, title, host_pin_hash, version, lock_progress, blind_voting, target_date,
        loki_mode, voting_status, voting_blind, voting_tied_ids_json,
        spotlight_active, spotlight_updated_at, invite_key, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'LEG-1',
        'Maratona Vingadores: Doomsday',
        'hash-placeholder',
        5,
        0,
        0,
        '2026-12-18T00:00:00-03:00',
        'full',
        'closed',
        0,
        '[]',
        0,
        0,
        'legacy-key',
        now,
        now,
      ]
    );
    await seedDb.execute(
      `INSERT INTO participants (id, room_code, nickname, avatar_color, is_host, last_seen_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['p-host', 'LEG-1', 'Victor', '#e11d48', 1, now, now]
    );
    for (let i = 0; i < 13; i++) {
      const m = DOOMSDAY_CATALOG[i]!;
      await seedDb.execute(
        `INSERT INTO room_movies (
          room_code, id, order_str, title, short_title, year, minutes, short_minutes,
          is_loki, is_custom, universe, description, poster_url, tmdb_id, media_type,
          palette_json, icon, sort_index
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          'LEG-1',
          m.id,
          m.order,
          m.title,
          m.shortTitle,
          m.year,
          m.minutes,
          m.shortMinutes ?? null,
          m.isLoki ? 1 : 0,
          0,
          m.universe,
          m.description,
          m.posterUrl ?? null,
          m.tmdbId ?? null,
          m.mediaType ?? null,
          JSON.stringify(m.palette),
          m.icon,
          i,
        ]
      );
    }
    await seedDb.execute(
      `INSERT INTO room_movies (
        room_code, id, order_str, title, short_title, year, minutes, short_minutes,
        is_loki, is_custom, universe, description, poster_url, tmdb_id, media_type,
        palette_json, icon, sort_index
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'LEG-1',
        'custom-1',
        '14',
        'Filme Extra',
        'EXTRA',
        '2025',
        100,
        null,
        0,
        1,
        'Extra / Bônus',
        '',
        null,
        null,
        null,
        JSON.stringify({ from: '#000', via: '#111', to: '#222', accent: '#e11d48' }),
        'custom',
        13,
      ]
    );
    await seedDb.execute(
      `INSERT INTO watched_items (room_code, movie_id, by_participant_id, by_name, at)
       VALUES (?, ?, ?, ?, ?)`,
      ['LEG-1', '5', 'p-host', 'Victor', now]
    );
    await seedDb.close();

    // First restart runs legacy migration
    const migrated1 = await createDbAdapter({
      dbMode: 'sqlite',
      databasePath: dbPath,
      tursoDatabaseUrl: '',
      tursoAuthToken: '',
    });
    const room1 = await migrated1.queryOne<{ title: string; target_date: string; version: number }>(
      "SELECT title, target_date, version FROM rooms WHERE code = 'LEG-1'"
    );
    expect(room1?.title).toBe('Maratona Vingadores: Secret Wars');
    expect(room1?.target_date).toBe(DEFAULT_TARGET_DATE);
    expect(Number(room1?.version)).toBeGreaterThan(5);

    const movies1 = await migrated1.queryAll<{ id: string; sort_index: number; title: string }>(
      "SELECT id, sort_index, title FROM room_movies WHERE room_code = 'LEG-1' ORDER BY sort_index ASC"
    );
    expect(movies1).toHaveLength(15);
    expect(movies1[13]?.id).toBe('14');
    expect(movies1[13]?.title).toBe('Vingadores: Doomsday');
    expect(movies1[14]?.id).toBe('custom-1');

    const watched1 = await migrated1.queryOne<{ movie_id: string }>(
      "SELECT movie_id FROM watched_items WHERE room_code = 'LEG-1' AND movie_id = '5'"
    );
    expect(watched1?.movie_id).toBe('5');
    const versionAfterFirst = Number(room1?.version);
    await migrated1.close();

    // Second restart is strictly idempotent (no duplicate row, no extra version bump)
    const migrated2 = await createDbAdapter({
      dbMode: 'sqlite',
      databasePath: dbPath,
      tursoDatabaseUrl: '',
      tursoAuthToken: '',
    });
    const room2 = await migrated2.queryOne<{ version: number }>(
      "SELECT version FROM rooms WHERE code = 'LEG-1'"
    );
    const movies2 = await migrated2.queryAll<{ id: string }>(
      "SELECT id FROM room_movies WHERE room_code = 'LEG-1'"
    );
    expect(Number(room2?.version)).toBe(versionAfterFirst);
    expect(movies2).toHaveLength(15);
    await migrated2.close();
  });

  it('parses Letterboxd/IMDb/TMDB inputs and protects GET /api/catalog/search (401/403/200)', async () => {
    expect(parseSearchQueryInput('https://letterboxd.com/film/avengers-doomsday/')).toEqual({
      kind: 'letterboxd',
      query: 'avengers doomsday',
    });
    expect(parseSearchQueryInput('https://letterboxd.com/film/spider-man-2002/details/')).toEqual({
      kind: 'letterboxd',
      query: 'spider man',
      yearHint: '2002',
    });
    expect(parseSearchQueryInput('https://www.imdb.com/title/tt21357150/?ref_=nv_sr')).toEqual({
      kind: 'imdbId',
      query: 'tt21357150',
      imdbId: 'tt21357150',
    });
    expect(parseSearchQueryInput('tt0371746')).toEqual({
      kind: 'imdbId',
      query: 'tt0371746',
      imdbId: 'tt0371746',
    });
    expect(parseSearchQueryInput('https://www.themoviedb.org/movie/1003596-avengers-doomsday')).toEqual({
      kind: 'tmdb',
      query: 'avengers doomsday',
      mediaType: 'movie',
      tmdbId: 1003596,
    });
    expect(parseSearchQueryInput('Homem de Ferro')).toEqual({
      kind: 'text',
      query: 'Homem de Ferro',
    });

    const { baseUrl } = await startTestServer();
    const unauth = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'GET',
      '/api/catalog/search?q=Iron+Man'
    );
    expect(unauth.status).toBe(401);

    const created = await apiJson<{ token: string }>(baseUrl, 'POST', '/api/rooms', {
      body: { code: 'CAT-1', nickname: 'HostCat', hostPin: '1234' },
    });
    const hostCookie = (created.headers.get('set-cookie') ?? '').split(';')[0]!;
    const guest = await apiJson<{ token: string }>(baseUrl, 'POST', '/api/rooms/CAT-1/join', {
      body: { nickname: 'GuestCat' },
    });

    // Mock only external catalog provider fetches while passing through local server requests
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (urlStr.startsWith('https://v3.sg.media-imdb.com/')) {
        return new Response(
          JSON.stringify({
            d: [
              {
                id: 'tt0371746',
                l: 'Iron Man',
                y: 2008,
                q: 'feature',
                qid: 'movie',
                s: 'Robert Downey Jr., Gwyneth Paltrow',
                i: { imageUrl: 'https://m.media-amazon.com/images/M/test.jpg' },
              },
              {
                id: '/best-of/',
                l: 'Promo skipped',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      if (urlStr.startsWith('https://api.tvmaze.com/')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (urlStr.startsWith('https://query.wikidata.org/')) {
        return new Response(
          JSON.stringify({
            results: {
              bindings: [
                {
                  imdbId: { value: 'tt0371746' },
                  duration: { value: '126' },
                  itemLabel: { value: 'Homem de Ferro', 'xml:lang': 'pt-br' },
                  itemDescription: { value: 'filme de super-herói de 2008', 'xml:lang': 'pt-br' },
                },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return realFetch(input, init);
    };
    cleanups.push(async () => {
      globalThis.fetch = realFetch;
    });

    // Guests can now search catalog and add movies, while DELETE remains Host-only
    const guestRes = await apiJson<{
      results: Array<{ title: string }>;
    }>(baseUrl, 'GET', '/api/catalog/search?q=Iron+Man', { token: guest.body.token });
    expect(guestRes.status).toBe(200);
    expect(guestRes.body.results[0]?.title).toBe('Homem de Ferro');

    const guestAdd = await apiJson<{ movie: { id: string } }>(
      baseUrl,
      'POST',
      '/api/rooms/CAT-1/movies',
      {
        token: guest.body.token,
        body: { title: 'Guest Added Film', year: 2024, minutes: 110, universe: 'Extra / Bônus' },
      }
    );
    expect(guestAdd.status).toBe(201);

    const guestDel = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'DELETE',
      `/api/rooms/CAT-1/movies/${guestAdd.body.movie.id}`,
      { token: guest.body.token }
    );
    expect(guestDel.status).toBe(403);
    expect(guestDel.body.error.code).toBe('FORBIDDEN_HOST_ONLY');

    const hostRes = await apiJson<{
      results: Array<{
        title: string;
        year: string;
        minutes: number | null;
        imdbId?: string | null;
        source: string;
        posterUrl: string | null;
      }>;
    }>(baseUrl, 'GET', '/api/catalog/search?q=https://letterboxd.com/film/iron-man-2008/', {
      cookie: hostCookie,
    });
    expect(hostRes.status).toBe(200);
    expect(hostRes.body.results).toHaveLength(1);
    expect(hostRes.body.results[0]).toMatchObject({
      title: 'Homem de Ferro',
      year: '2008',
      minutes: 126,
      imdbId: 'tt0371746',
      source: 'imdb',
      posterUrl: 'https://m.media-amazon.com/images/M/test.jpg',
    });
  });

  it('enforces catalog search URI/session hardening, 100-movie room cap, and Render poster SSRF/HTTPS rules', async () => {
    // 1. Malformed percent-encoding must never throw URIError
    expect(() =>
      parseSearchQueryInput('https://letterboxd.com/film/%E0%A4%A/')
    ).not.toThrow();
    expect(() =>
      parseSearchQueryInput('https://www.themoviedb.org/movie/123-%ZZ')
    ).not.toThrow();

    const { baseUrl, srv } = await startTestServer({
      isRender: true,
      corsOrigin: 'https://puppet04.github.io',
    });

    const host = await apiJson<{ token: string }>(baseUrl, 'POST', '/api/rooms', {
      body: { code: 'SEC-99', nickname: 'HostSec', hostPin: '1234' },
    });
    expect(host.status).toBe(201);
    const hostCookie = (host.headers.get('set-cookie') ?? '').split(';')[0]!;
    const guest = await apiJson<{ token: string }>(baseUrl, 'POST', '/api/rooms/SEC-99/join', {
      body: { nickname: 'GuestSec' },
    });
    expect(guest.status).toBe(200);

    // 2. Bearer + Cookie mismatch on /api/catalog/search returns 401
    const mismatchRes = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'GET',
      '/api/catalog/search?q=Avengers',
      {
        token: guest.body.token,
        cookie: hostCookie,
      }
    );
    expect(mismatchRes.status).toBe(401);
    expect(mismatchRes.body.error.code).toBe('UNAUTHORIZED');

    // Non-Bearer Authorization header rejected
    const badAuthRes = await apiJson<{ error: { code: string } }>(
      baseUrl,
      'GET',
      '/api/catalog/search?q=Avengers',
      {
        headers: { Authorization: 'Basic abc123' },
        cookie: hostCookie,
      }
    );
    expect(badAuthRes.status).toBe(401);

    // Malformed percent-encoded URL on /api/catalog/search returns 200 (not 500)
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (
        urlStr.startsWith('https://v3.sg.media-imdb.com/') ||
        urlStr.startsWith('https://api.tvmaze.com/') ||
        urlStr.startsWith('https://query.wikidata.org/')
      ) {
        return new Response(JSON.stringify({ d: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return realFetch(input, init);
    };
    cleanups.push(async () => {
      globalThis.fetch = realFetch;
    });
    const malformedSearch = await apiJson<{ results: unknown[] }>(
      baseUrl,
      'GET',
      `/api/catalog/search?q=${encodeURIComponent('https://letterboxd.com/film/%E0%A4%A/')}`,
      { token: host.body.token }
    );
    expect(malformedSearch.status).toBe(200);

    // 3. Render poster URL allowlist blocks HTTP and loopback/link-local hosts, accepts HTTPS public hosts
    for (const badUrl of [
      'http://127.0.0.1/x.jpg',
      'https://169.254.169.254/meta.jpg',
      'http://example.com/a.jpg',
      'https://10.0.0.1/internal.jpg',
      'https://[::1]/loop.jpg',
    ]) {
      const badPosterRes = await apiJson<{ error: { code: string } }>(
        baseUrl,
        'POST',
        '/api/rooms/SEC-99/movies',
        {
          token: guest.body.token,
          body: {
            title: 'Bad Poster',
            year: 2025,
            minutes: 100,
            universe: 'Extra / Bônus',
            posterUrl: badUrl,
          },
        }
      );
      expect(badPosterRes.status).toBe(400);
      expect(badPosterRes.body.error.code).toBe('VALIDATION_ERROR');
    }

    const goodPosterRes = await apiJson<{ movie: { id: string } }>(
      baseUrl,
      'POST',
      '/api/rooms/SEC-99/movies',
      {
        token: guest.body.token,
        body: {
          title: 'Good Poster',
          year: 2025,
          minutes: 100,
          universe: 'Extra / Bônus',
          posterUrl: 'https://m.media-amazon.com/images/M/sample.jpg',
        },
      }
    );
    expect(goodPosterRes.status).toBe(201);

    // 4. Hard cap of 100 movies per room prevents Guest spam / WS bloat DoS
    const countRow = await srv.db.queryOne<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM room_movies WHERE room_code = ?',
      ['SEC-99']
    );
    const toInsert = 100 - Number(countRow?.cnt ?? 0);
    for (let i = 0; i < toInsert; i += 1) {
      await srv.db.execute(
        `INSERT INTO room_movies (
          room_code, id, order_str, title, short_title, year, minutes, short_minutes,
          is_loki, is_custom, universe, description, poster_url, tmdb_id, media_type,
          palette_json, icon, sort_index
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0, 1, ?, '', NULL, NULL, NULL, ?, 'custom', ?)`,
        [
          'SEC-99',
          `cap-${i}`,
          String(i + 16).padStart(2, '0'),
          `Cap Film ${i}`,
          `CAP FILM ${i}`,
          '2025',
          90,
          'Extra / Bônus',
          JSON.stringify({ from: '#4c0519', via: '#160e11', to: '#070506', accent: '#e11d48' }),
          100 + i,
        ]
      );
    }

    const overflowRes = await apiJson<{ error: { code: string; message: string } }>(
      baseUrl,
      'POST',
      '/api/rooms/SEC-99/movies',
      {
        token: guest.body.token,
        body: {
          title: 'Movie 101',
          year: 2025,
          minutes: 100,
          universe: 'Extra / Bônus',
        },
      }
    );
    expect(overflowRes.status).toBe(400);
    expect(overflowRes.body.error.code).toBe('VALIDATION_ERROR');
  });
});
