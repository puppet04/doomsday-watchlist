import {
  ApiClient,
  fetchDynamicCatalog,
  joinAsGuest,
  setupRoomWithHost,
  uniqueRoomCode,
} from '../../helpers/api-client';
import { expect, test } from '../../helpers/fixtures';
import { acquireRateLimitTarget } from '../../helpers/server';
import {
  assertNoUncaughtPageErrors,
  assertNoXssExecuted,
  createRoomViaUi,
  joinRoomViaUi,
  openHostPanelIfToggleExists,
} from '../../helpers/ui-helpers';

test.describe('Tier 2 — Group A: Auth, Room Lifecycle, WS Security, XSS & Ephemeral Warning', () => {
  test('T2-A1: Duplicate room creation returns 409 ROOM_ALREADY_EXISTS (exact & case variant)', async ({
    api,
  }) => {
    const code = uniqueRoomCode('DUP');
    const first = await api.createRoom({
      code,
      nickname: 'FirstHost',
      hostPin: '2026',
    });
    expect(first.status).toBe(201);

    const exactDup = await api.createRoom({
      code,
      nickname: 'SecondHost',
      hostPin: '2026',
    });
    expect(exactDup.status).toBe(409);
    expect(exactDup.error?.code).toBe('ROOM_ALREADY_EXISTS');
    expect(exactDup.error?.message.length).toBeGreaterThan(0);

    const lowerDup = await api.createRoom({
      code: code.toLowerCase(),
      nickname: 'ThirdHost',
      hostPin: '2026',
    });
    expect(lowerDup.status).toBe(409);
    expect(lowerDup.error?.code).toBe('ROOM_ALREADY_EXISTS');
  });

  test('T2-A2: Unknown room join (404 ROOM_NOT_FOUND) & empty/invalid room code or nickname (400 VALIDATION_ERROR)', async ({
    api,
  }) => {
    const missingJoin = await api.joinRoom(uniqueRoomCode('NOPE'), { nickname: 'Ghost' });
    expect(missingJoin.status).toBe(404);
    expect(missingJoin.error?.code).toBe('ROOM_NOT_FOUND');
    expect(missingJoin.error?.message.length).toBeGreaterThan(0);

    const invalidRoomInputs = [
      { code: '', nickname: 'ValidNick', hostPin: '2026' },
      { code: '   ', nickname: 'ValidNick', hostPin: '2026' },
      { code: '!!!@@@', nickname: 'ValidNick', hostPin: '2026' },
      { code: uniqueRoomCode('N1'), nickname: '', hostPin: '2026' },
      { code: uniqueRoomCode('N2'), nickname: '   ', hostPin: '2026' },
    ];

    for (const payload of invalidRoomInputs) {
      const res = await api.createRoom(payload);
      expect(res.status, `Expected 400 for payload ${JSON.stringify(payload)}`).toBe(400);
      expect(res.error?.code).toBe('VALIDATION_ERROR');
    }
  });

  test('T2-A3: Invalid Host PIN formats rejected (400 VALIDATION_ERROR) while 4-digit & 6-digit PINs succeed', async ({
    api,
  }) => {
    const invalidPins = ['abc1', '123', '1234567', '', '12 34', '12.4'];
    for (const badPin of invalidPins) {
      const res = await api.createRoom({
        code: uniqueRoomCode('PIN'),
        nickname: 'PinTester',
        hostPin: badPin,
      });
      expect(res.status, `Expected 400 for PIN "${badPin}"`).toBe(400);
      expect(res.error?.code).toBe('VALIDATION_ERROR');
    }

    const ok4 = await api.createRoom({
      code: uniqueRoomCode('P4'),
      nickname: 'Pin4Host',
      hostPin: '1234',
    });
    expect(ok4.status).toBe(201);

    const ok6 = await api.createRoom({
      code: uniqueRoomCode('P6'),
      nickname: 'Pin6Host',
      hostPin: '654321',
    });
    expect(ok6.status).toBe(201);
  });

  test('T2-A4: Wrong Host PIN (401 INVALID_PIN) & brute-force rate limit (429 RATE_LIMITED after 5/min)', async ({
    spawnServer,
  }) => {
    const target = await acquireRateLimitTarget(spawnServer);
    try {
      const rlApi = new ApiClient(target.baseUrl);
      const validPin = '9081';
      const { code } = await setupRoomWithHost(rlApi, {
        code: uniqueRoomCode('RL'),
        nickname: 'HostRL',
        hostPin: validPin,
      });
      const guest = await joinAsGuest(rlApi, code, 'BruteForcer');

      for (let attempt = 1; attempt <= 5; attempt++) {
        const wrongRes = await guest.api.hostAuth(code, `000${attempt}`);
        expect(wrongRes.status, `Attempt ${attempt} should return 401 INVALID_PIN`).toBe(401);
        expect(wrongRes.error?.code).toBe('INVALID_PIN');
      }

      // 6th attempt within 1 minute MUST be rate-limited even with the correct PIN!
      const sixthRes = await guest.api.hostAuth(code, validPin);
      expect(sixthRes.status).toBe(429);
      expect(sixthRes.error?.code).toBe('RATE_LIMITED');
    } finally {
      await target.stop();
    }
  });

  test('T2-A5: Missing, malformed, tampered & cross-room Bearer tokens return 401 UNAUTHORIZED', async ({
    api,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;
    const roomA = await setupRoomWithHost(api, { nickname: 'HostRoomA' });
    const roomB = await setupRoomWithHost(api, { nickname: 'HostRoomB' });

    // Flip last character of valid token signature
    const lastChar = roomB.hostToken.slice(-1);
    const flippedChar = lastChar === 'a' ? 'b' : 'a';
    const tamperedToken = `${roomB.hostToken.slice(0, -1)}${flippedChar}`;

    const badTokenCases: Array<{ label: string; token: string | null }> = [
      { label: 'missing header', token: null },
      { label: 'malformed token', token: 'not.a.valid.token' },
      { label: 'tampered signature', token: tamperedToken },
      { label: 'cross-room token (Room A -> Room B)', token: roomA.hostToken },
    ];

    for (const tc of badTokenCases) {
      const snapRes = await api.getRoom(roomB.code, { token: tc.token });
      expect(snapRes.status, `GET /rooms/${roomB.code} (${tc.label})`).toBe(401);
      expect(snapRes.error?.code).toBe('UNAUTHORIZED');

      const mutRes = await api.setWatched(roomB.code, m0.id, true, { token: tc.token });
      expect(mutRes.status, `PUT /watched (${tc.label})`).toBe(401);
      expect(mutRes.error?.code).toBe('UNAUTHORIZED');
    }
  });

  test('T2-A6: Unauthenticated WS closed with 4001 (~5s), invalid token & pre-auth frames rejected', async ({
    api,
    wsFactory,
  }) => {
    const { code, hostToken } = await setupRoomWithHost(api, { nickname: 'HostWsSec' });

    // (a) Silent unauthenticated WS closes with 4001 around ~5s
    const startMs = Date.now();
    const idleWs = await wsFactory.connect();
    const idleClose = await idleWs.waitForClose(8_500);
    const elapsedMs = Date.now() - startMs;
    expect(idleClose.code).toBe(4001);
    expect(elapsedMs).toBeGreaterThanOrEqual(3_500);
    expect(elapsedMs).toBeLessThanOrEqual(7_500);

    // (b) Invalid/tampered token on room:subscribe rejected & closed with 4001
    const badWs = await wsFactory.connect();
    const tampered = `${hostToken.slice(0, -1)}${hostToken.endsWith('z') ? 'y' : 'z'}`;
    badWs.send('room:subscribe', { roomCode: code, token: tampered });
    const badClose = await badWs.waitForClose(5_000);
    expect(badClose.code).toBe(4001);

    // (c) Non-subscribe frame sent before auth is rejected
    const preAuthWs = await wsFactory.connect();
    const cursor = preAuthWs.mark();
    preAuthWs.send('reaction:send', { emoji: '🔥' });
    const outcome = await Promise.race([
      preAuthWs
        .waitForEvent('error', undefined, 6_500, { fromIndex: cursor })
        .then((e) => ({ kind: 'error' as const, code: e.payload.code })),
      preAuthWs.waitForClose(6_500).then((c) => ({ kind: 'close' as const, code: c.code })),
    ]);
    if (outcome.kind === 'error') {
      expect(['UNAUTHORIZED', 'VALIDATION_ERROR']).toContain(outcome.code);
    } else {
      expect(outcome.code).toBe(4001);
    }
  });

  test('T2-A7: Frontend WS client NEVER passes session token in WS URL query string', async ({
    multiBrowser,
  }) => {
    const session = await multiBrowser.createSession({ stubTmdbImages: true });
    const observedWsUrls: string[] = [];

    session.page.on('websocket', (ws) => {
      observedWsUrls.push(ws.url());
    });

    await createRoomViaUi(session.page, {
      nickname: 'WsQueryCheck',
      pin: '2026',
    });

    await expect
      .poll(() => observedWsUrls.length, {
        timeout: 10_000,
        message: 'Expected browser SPA to establish at least one WebSocket connection',
      })
      .toBeGreaterThan(0);

    for (const rawUrl of observedWsUrls) {
      const parsed = new URL(rawUrl);
      const paramNames = Array.from(parsed.searchParams.keys());
      for (const name of paramNames) {
        expect(name).not.toMatch(/token|auth|jwt|secret|pin/i);
      }
      expect(parsed.search).not.toMatch(/token|bearer/i);
    }

    assertNoUncaughtPageErrors(session);
  });

  test('T2-A8: 13-endpoint Host-only authorization matrix returns 403 FORBIDDEN_HOST_ONLY while Guests can add movies', async ({
    api,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostMatrix' });
    const guest = await joinAsGuest(api, code, 'GuestMatrix');

    // Add a real custom movie so DELETE /movies/:id targets an existing movie ID
    const customRes = await hostApi.addMovie(code, {
      title: 'Matrix Protected Movie',
      year: 2024,
      minutes: 100,
      universe: 'Terra-616',
    });
    expect(customRes.status).toBe(201);
    const customId = customRes.body.movie.id;

    // Guests CAN add movies collaboratively (DELETE remains Host-only below)
    const guestAddRes = await guest.api.addMovie(code, {
      title: 'Guest Collaborative Movie',
      year: 2025,
      minutes: 90,
      universe: 'Extra / Bônus',
    });
    expect(guestAddRes.status).toBe(201);

    const exportRes = await guest.api.exportRoom(code);
    expect(exportRes.status).toBe(200);

    const hostOnlyCalls: Array<{ name: string; run: () => Promise<{ status: number; error?: { code: string } }> }> = [
      { name: 'PATCH /settings', run: () => guest.api.updateSettings(code, { lockProgress: true }) },
      { name: 'DELETE /movies/:id', run: () => guest.api.deleteMovie(code, customId) },
      { name: 'POST /host/leave', run: () => guest.api.hostLeave(code) },
      { name: 'POST /import', run: () => guest.api.importRoom(code, exportRes.body) },
      { name: 'POST /voting/open', run: () => guest.api.openVoting(code, { blind: false }) },
      { name: 'POST /voting/reveal', run: () => guest.api.revealVoting(code) },
      { name: 'POST /voting/tiebreak', run: () => guest.api.tiebreakVoting(code, { mode: 'random' }) },
      { name: 'POST /voting/reset', run: () => guest.api.resetVoting(code) },
      { name: 'POST /watch-session/start', run: () => guest.api.startWatchSession(code, m0.id) },
      { name: 'POST /watch-session/countdown', run: () => guest.api.startCountdown(code, 3) },
      { name: 'POST /watch-session/playback', run: () => guest.api.controlPlayback(code, { action: 'play' }) },
      { name: 'POST /watch-session/finish', run: () => guest.api.finishWatchSession(code, {}) },
      { name: 'PATCH /spotlight', run: () => guest.api.updateSpotlight(code, { active: true, movieId: m0.id }) },
    ];

    for (const entry of hostOnlyCalls) {
      const res = await entry.run();
      expect(res.status, `${entry.name} MUST reject non-host with 403`).toBe(403);
      expect(res.error?.code, `${entry.name} error.code MUST be FORBIDDEN_HOST_ONLY`).toBe(
        'FORBIDDEN_HOST_ONLY',
      );
    }
  });

  test('T2-A9: Stored-XSS payloads in participant nicknames never execute on Host or Guest pages', async ({
    api,
    multiBrowser,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;
    const { host, guests } = await multiBrowser.createHostAndGuests(1, { stubTmdbImages: true });
    const guestSession = guests[0]!;

    const roomCode = await createRoomViaUi(host.page, {
      nickname: 'HostSafe',
      pin: '2026',
    });

    const imgXss = '<img src=x onerror=window.__xss=1>';
    const scriptXss = '<script>window.__xss=1</script>';

    // Guest 1 joins via API with img onerror XSS and triggers watched attribution
    const xssGuest = await joinAsGuest(api, roomCode, imgXss);
    expect((await xssGuest.api.setWatched(roomCode, m0.id, true)).status).toBe(200);

    // Guest 2 joins via UI with script tag XSS
    await joinRoomViaUi(guestSession.page, {
      code: roomCode,
      nickname: scriptXss,
      viaDeepLink: true,
    });

    // Wait for escaped literal nickname text to render on Host page
    await expect(host.page.getByText(imgXss).first()).toBeVisible({ timeout: 10_000 });

    await assertNoXssExecuted(host.page);
    await assertNoXssExecuted(guestSession.page);
    assertNoUncaughtPageErrors(host);
    assertNoUncaughtPageErrors(guestSession);
  });

  test('T2-A10: RENDER=true without TURSO_DATABASE_URL reports ephemeralWarning: true and renders Host Panel notice', async ({
    spawnServer,
    multiBrowser,
    api,
  }) => {
    // 1. Spawn isolated server emulating Render free tier without Turso cloud DB
    const renderSrv = await spawnServer({
      envOverrides: { RENDER: 'true' },
      unsetEnv: ['TURSO_DATABASE_URL', 'TURSO_AUTH_TOKEN'],
    });

    const renderApi = new ApiClient(renderSrv.baseUrl);
    const renderHealth = await renderApi.getHealth();
    expect(renderHealth.status).toBe(200);
    expect(renderHealth.body.dbMode).toBe('sqlite');
    expect(renderHealth.body.persistent).toBe(false);
    expect(renderHealth.body.ephemeralWarning).toBe(true);

    // 2. Host Panel on ephemeral Render instance displays discreet persistence warning
    const renderSession = await multiBrowser.createSession({
      baseUrl: renderSrv.baseUrl,
      stubTmdbImages: true,
    });
    await createRoomViaUi(renderSession.page, {
      baseUrl: renderSrv.baseUrl,
      nickname: 'HostRender',
      pin: '2026',
    });
    await openHostPanelIfToggleExists(renderSession.page);

    const ephemeralNotice = renderSession.page.getByText(
      /ef[eê]mer|turso|backup.*json|armazenamento tempor[aá]rio|reiniciar/i,
    );
    await expect(ephemeralNotice.first()).toBeVisible({ timeout: 8_000 });
    assertNoUncaughtPageErrors(renderSession);

    // 3. Verify standard persistent server does NOT report ephemeralWarning
    const stdHealth = await api.getHealth();
    expect(stdHealth.status).toBe(200);
    expect(stdHealth.body.ephemeralWarning).toBe(false);

    const stdSession = await multiBrowser.createSession({ stubTmdbImages: true });
    await createRoomViaUi(stdSession.page, {
      nickname: 'HostLocal',
      pin: '2026',
    });
    await openHostPanelIfToggleExists(stdSession.page);
    await expect(
      stdSession.page.getByText(/disco ef[eê]mero|armazenamento ef[eê]mero|tempor[aá]rio/i),
    ).toHaveCount(0);
    assertNoUncaughtPageErrors(stdSession);
  });
});
