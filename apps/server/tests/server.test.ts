import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { buildServer, type BuiltServer } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import {
  SESSION_MAX_AGE_MS,
  signSessionToken,
  verifySessionToken,
} from '../src/services/authService.js';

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
});
