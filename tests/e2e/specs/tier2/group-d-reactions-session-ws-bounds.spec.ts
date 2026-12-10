import {
  fetchDynamicCatalog,
  joinAsGuest,
  setupRoomWithHost,
} from '../../helpers/api-client';
import { expect, test } from '../../helpers/fixtures';
import {
  assertNoUncaughtPageErrors,
  assertNoXssExecuted,
  createRoomViaUi,
  joinRoomViaUi,
} from '../../helpers/ui-helpers';

test.describe('Tier 2 — Group D: Reaction Rate Limit, Invalid Emoji, Session Bounds, Pause XSS & WS Grace', () => {
  test('T2-D1: Reaction rate limit (5 / 3s per participant), independent second bucket & 3s window recovery', async ({
    api,
    wsFactory,
  }) => {
    const { code, hostToken } = await setupRoomWithHost(api, { nickname: 'HostRate' });
    const guestA = await joinAsGuest(api, code, 'FlooderA');
    const guestB = await joinAsGuest(api, code, 'PoliteB');

    const { ws: hostWs } = await wsFactory.connectAndSubscribe(code, hostToken);
    const { ws: guestAWs } = await wsFactory.connectAndSubscribe(code, guestA.token);
    const { ws: guestBWs } = await wsFactory.connectAndSubscribe(code, guestB.token);

    // Guest A floods 7 valid reactions immediately (< 500ms)
    const hostCursor = hostWs.mark();
    const errCursor = guestAWs.mark();
    for (let i = 0; i < 7; i++) {
      guestAWs.send('reaction:send', { emoji: '🔥' });
    }

    const burstsFromA = (
      await hostWs.collectEvents('reaction:burst', 600, { fromIndex: hostCursor })
    ).filter((e) => e.payload.byParticipantId === guestA.participant.id);
    const rateErrors = guestAWs
      .getEvents(errCursor)
      .filter((e) => e.type === 'error' && (e.payload as { code?: string }).code === 'RATE_LIMITED');

    expect(burstsFromA).toHaveLength(5);
    expect(rateErrors.length).toBeGreaterThanOrEqual(2);

    // Second participant bucket is independent while Guest A is throttled
    const bCursor = hostWs.mark();
    guestBWs.send('reaction:send', { emoji: '🍿' });
    const burstB = await hostWs.waitForEvent(
      'reaction:burst',
      (p) => p.byParticipantId === guestB.participant.id && p.emoji === '🍿',
      3_000,
      { fromIndex: bCursor },
    );
    expect(burstB.payload.emoji).toBe('🍿');

    // Wait for the 3s sliding window to expire, then verify Guest A recovers cleanly
    await new Promise((r) => setTimeout(r, 3_200));
    const recoverCursor = hostWs.mark();
    guestAWs.send('reaction:send', { emoji: '💚' });
    const recoveredBurst = await hostWs.waitForEvent(
      'reaction:burst',
      (p) => p.byParticipantId === guestA.participant.id && p.emoji === '💚',
      3_000,
      { fromIndex: recoverCursor },
    );
    expect(recoveredBurst.payload.emoji).toBe('💚');
  });

  test('T2-D2: Non-allowlisted emoji on reaction:send returns WS VALIDATION_ERROR with zero broadcast', async ({
    api,
    wsFactory,
  }) => {
    const { code, hostToken } = await setupRoomWithHost(api, { nickname: 'HostEmoji' });
    const guest = await joinAsGuest(api, code, 'GuestBadEmoji');

    const { ws: hostWs } = await wsFactory.connectAndSubscribe(code, hostToken);
    const { ws: guestWs } = await wsFactory.connectAndSubscribe(code, guest.token);

    const badEmojis = ['💀', '😈', '<script>', ''];
    const hostCursor = hostWs.mark();
    const guestCursor = guestWs.mark();

    for (const bad of badEmojis) {
      guestWs.send('reaction:send', { emoji: bad });
    }

    const errors = await guestWs.collectEvents('error', 500, { fromIndex: guestCursor });
    const broadcasts = hostWs
      .getEvents(hostCursor)
      .filter((e) => e.type === 'reaction:burst');

    expect(errors.length).toBeGreaterThanOrEqual(badEmojis.length);
    for (const errEvt of errors) {
      expect(errEvt.payload.code).toBe('VALIDATION_ERROR');
    }
    expect(broadcasts).toHaveLength(0);
  });

  test('T2-D3: Watch session endpoints return 400 WATCH_SESSION_NOT_ACTIVE when no session is active', async ({
    api,
  }) => {
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostNoSess' });
    const guest = await joinAsGuest(api, code, 'GuestNoSess');

    const readyRes = await guest.api.setReady(code, true);
    expect(readyRes.status).toBe(400);
    expect(readyRes.error?.code).toBe('WATCH_SESSION_NOT_ACTIVE');

    const countdownRes = await hostApi.startCountdown(code, 3);
    expect(countdownRes.status).toBe(400);
    expect(countdownRes.error?.code).toBe('WATCH_SESSION_NOT_ACTIVE');

    const playbackRes = await hostApi.controlPlayback(code, { action: 'play' });
    expect(playbackRes.status).toBe(400);
    expect(playbackRes.error?.code).toBe('WATCH_SESSION_NOT_ACTIVE');

    const finishRes = await hostApi.finishWatchSession(code, { markWatched: false });
    expect(finishRes.status).toBe(400);
    expect(finishRes.error?.code).toBe('WATCH_SESSION_NOT_ACTIVE');
  });

  test('T2-D4: Watch session parameter bounds (404 unknown movie, invalid countdownSeconds, invalid playback action & negative seek)', async ({
    api,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostBounds' });

    const missingStart = await hostApi.startWatchSession(code, 'no-such-movie-999');
    expect(missingStart.status).toBe(404);
    expect(missingStart.error?.code).toBe('MOVIE_NOT_FOUND');

    expect((await hostApi.startWatchSession(code, m0.id)).status).toBe(200);

    const badCountdown = await hostApi.startCountdown(code, 10);
    expect(badCountdown.status).toBe(400);
    expect(badCountdown.error?.code).toBe('VALIDATION_ERROR');

    const badAction = await hostApi.controlPlayback(code, { action: 'rewind' });
    expect(badAction.status).toBe(400);
    expect(badAction.error?.code).toBe('VALIDATION_ERROR');

    const negSeek = await hostApi.controlPlayback(code, { action: 'seek', positionSec: -5 });
    expect(negSeek.status).toBe(400);
    expect(negSeek.error?.code).toBe('VALIDATION_ERROR');
  });

  test('T2-D5: Stored-XSS neutralization in watch:pause_request reason & Host pause reason', async ({
    api,
    wsFactory,
    multiBrowser,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;
    const { host, guests } = await multiBrowser.createHostAndGuests(1, { stubTmdbImages: true });
    const guestSession = guests[0]!;

    const roomCode = await createRoomViaUi(host.page, {
      nickname: 'HostPauseSafe',
      pin: '2026',
    });
    await joinRoomViaUi(guestSession.page, {
      code: roomCode,
      nickname: 'GuestPauseSafe',
      viaDeepLink: true,
    });

    // Authenticate an API Host & Guest WS in the same room to inject pause XSS payloads cleanly
    const apiActor = await joinAsGuest(api, roomCode, 'ApiPauseInjector');
    expect((await apiActor.api.hostAuth(roomCode, '2026')).status).toBe(200);
    expect((await apiActor.api.startWatchSession(roomCode, m0.id)).status).toBe(200);

    const { ws: injectorWs } = await wsFactory.connectAndSubscribe(roomCode, apiActor.token);
    const imgXss = '<img src=x onerror=window.__xss=1>';
    const scriptXss = '<script>window.__xss=1</script>';

    injectorWs.send('watch:pause_request', { reason: imgXss });
    expect(
      (
        await apiActor.api.controlPlayback(roomCode, {
          action: 'pause',
          positionSec: 12,
          reason: scriptXss,
        })
      ).status,
    ).toBe(200);

    // Wait for escaped pause reason to appear in UI
    await expect(host.page.getByText(imgXss).first()).toBeVisible({ timeout: 8_000 });

    await assertNoXssExecuted(host.page);
    await assertNoXssExecuted(guestSession.page);
    assertNoUncaughtPageErrors(host);
    assertNoUncaughtPageErrors(guestSession);
  });

  test('T2-D6: Non-host WS spotlight:update returns FORBIDDEN_HOST_ONLY & unknown spotlight movie returns 404', async ({
    api,
    wsFactory,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostSpotSec' });
    const guest = await joinAsGuest(api, code, 'GuestSpotSec');
    const { ws: guestWs } = await wsFactory.connectAndSubscribe(code, guest.token);

    const cursor = guestWs.mark();
    guestWs.send('spotlight:update', { active: true, movieId: m0.id });
    const errEvt = await guestWs.waitForEvent('error', undefined, 5_000, { fromIndex: cursor });
    expect(errEvt.payload.code).toBe('FORBIDDEN_HOST_ONLY');

    const snap = await hostApi.getRoom(code);
    expect(snap.status).toBe(200);
    expect(snap.body.room.spotlight.active).toBe(false);

    const badMovieSpot = await hostApi.updateSpotlight(code, {
      active: true,
      movieId: 'unknown-spotlight-999',
    });
    expect(badMovieSpot.status).toBe(404);
    expect(badMovieSpot.error?.code).toBe('MOVIE_NOT_FOUND');
  });

  test('T2-D7: Abrupt WS disconnect triggers ~10s grace timer and presence:updated marks Guest offline', async ({
    api,
    wsFactory,
  }) => {
    test.setTimeout(30_000);
    const { code, hostToken } = await setupRoomWithHost(api, { nickname: 'HostGrace' });
    const guest = await joinAsGuest(api, code, 'GuestDrop');

    const { ws: hostWs } = await wsFactory.connectAndSubscribe(code, hostToken);
    const onlineCursor = hostWs.mark();
    const { ws: guestWs } = await wsFactory.connectAndSubscribe(code, guest.token);

    await hostWs.waitForEvent(
      'presence:updated',
      (p) => p.participants.some((u) => u.id === guest.participant.id && u.online !== false),
      5_000,
      { fromIndex: onlineCursor },
    );

    // Abruptly terminate Guest TCP socket and wait event-driven for ~10s grace expiry
    const dropCursor = hostWs.mark();
    guestWs.terminate();

    const offlineEvt = await hostWs.waitForEvent(
      'presence:updated',
      (p) => {
        const entry = p.participants.find((u) => u.id === guest.participant.id);
        return !entry || entry.online === false;
      },
      16_000,
      { fromIndex: dropCursor },
    );

    expect(hostWs.isOpen()).toBe(true);
    const guestRecord = offlineEvt.payload.participants.find((u) => u.id === guest.participant.id);
    expect(!guestRecord || guestRecord.online === false).toBe(true);
  });
});
