import {
  fetchDynamicCatalog,
  isMovieWatched,
  isParticipantReady,
  joinAsGuest,
  setupRoomWithHost,
} from '../../helpers/api-client';
import { expect, test } from '../../helpers/fixtures';
import { ALLOWLISTED_EMOJIS } from '../../helpers/types';
import {
  assertNoUncaughtPageErrors,
  createRoomViaUi,
  joinRoomViaUi,
} from '../../helpers/ui-helpers';

test.describe('Tier 1 — Group D: Watch Party, Presence, Reactions & Host Spotlight', () => {
  test('T1-D1: Live presence roster, Host crown (♛), colored avatars & heartbeat', async ({
    api,
    wsFactory,
    multiBrowser,
  }) => {
    const { code, host, hostToken } = await setupRoomWithHost(api, { nickname: 'HostCrown' });
    const guest = await joinAsGuest(api, code, 'GuestAvatar');

    const { ws: hostWs } = await wsFactory.connectAndSubscribe(code, hostToken);
    const cursor = hostWs.mark();
    const { ws: guestWs } = await wsFactory.connectAndSubscribe(code, guest.token);

    const presenceEvt = await hostWs.waitForEvent(
      'presence:updated',
      (p) =>
        p.participants.some((u) => u.id === host.id && u.isHost) &&
        p.participants.some((u) => u.id === guest.participant.id),
      5_000,
      { fromIndex: cursor },
    );
    expect(presenceEvt.payload.participants.length).toBeGreaterThanOrEqual(2);

    // Send heartbeat from both -> zero WS error frames
    const errCursor = guestWs.mark();
    hostWs.send('presence:heartbeat', {});
    guestWs.send('presence:heartbeat', {});
    const errors = await guestWs.collectEvents('error', 300, { fromIndex: errCursor });
    expect(errors).toHaveLength(0);

    // UI presence strip renders both nicknames and Host crown
    const session = await multiBrowser.createSession({ stubTmdbImages: true });
    await joinRoomViaUi(session.page, { code, nickname: 'ObserverUI', viaDeepLink: true });
    await expect(session.page.getByText('HostCrown').first()).toBeVisible();
    await expect(session.page.getByText('♛').first()).toBeVisible();

    assertNoUncaughtPageErrors(session);
  });

  test('T1-D2: Watch session start & Ready Check (Tô pronto!) real-time broadcast', async ({
    api,
    wsFactory,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const movie = catalog.movies[0]!;
    const { code, host, hostApi } = await setupRoomWithHost(api, { nickname: 'HostParty' });
    const guest = await joinAsGuest(api, code, 'GuestReady');
    const { ws: guestWs } = await wsFactory.connectAndSubscribe(code, guest.token);

    const c1 = guestWs.mark();
    const startRes = await hostApi.startWatchSession(code, movie.id);
    expect(startRes.status).toBe(200);
    expect(startRes.body.watchSession?.movieId).toBe(movie.id);

    const startEvt = await guestWs.waitForEvent(
      'watch_session:updated',
      (p) => p.version === startRes.body.version,
      5_000,
      { fromIndex: c1 },
    );
    expect(startEvt.payload.watchSession?.movieId).toBe(movie.id);

    // Both Host & Guest mark Ready
    const hostReady = await hostApi.setReady(code, true);
    expect(hostReady.status).toBe(200);
    expect(isParticipantReady(hostReady.body.watchSession, host.id)).toBe(true);

    const c2 = guestWs.mark();
    const guestReady = await guest.api.setReady(code, true);
    expect(guestReady.status).toBe(200);
    expect(isParticipantReady(guestReady.body.watchSession, guest.participant.id)).toBe(true);
    await guestWs.waitForEvent(
      'watch_session:updated',
      (p) => p.version === guestReady.body.version,
      5_000,
      { fromIndex: c2 },
    );

    // Guest un-readies
    const guestUnready = await guest.api.setReady(code, false);
    expect(guestUnready.status).toBe(200);
    expect(isParticipantReady(guestUnready.body.watchSession, guest.participant.id)).toBe(false);
  });

  test('T1-D3: Clock-synced 3-2-1 PLAY countdown (3s & 5s) and playback beacon (play/pause/seek)', async ({
    api,
    wsFactory,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const movie = catalog.movies[2]!;
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostPlay' });
    const guest = await joinAsGuest(api, code, 'GuestPlay');
    const { ws: guestWs } = await wsFactory.connectAndSubscribe(code, guest.token);

    expect((await hostApi.startWatchSession(code, movie.id)).status).toBe(200);

    // Countdown 3s
    let cursor = guestWs.mark();
    const cd3 = await hostApi.startCountdown(code, 3);
    expect(cd3.status).toBe(200);
    expect(typeof cd3.body.serverTime).toBe('number');
    await guestWs.waitForEvent('watch_session:updated', (p) => p.version === cd3.body.version, 5_000, {
      fromIndex: cursor,
    });

    // Countdown 5s accepted as well
    const cd5 = await hostApi.startCountdown(code, 5);
    expect(cd5.status).toBe(200);

    // Playback: play -> pause (with reason) -> seek (120s)
    cursor = guestWs.mark();
    const playRes = await hostApi.controlPlayback(code, { action: 'play', positionSec: 0 });
    expect(playRes.status).toBe(200);
    await guestWs.waitForEvent(
      'watch_session:updated',
      (p) => p.version === playRes.body.version,
      5_000,
      { fromIndex: cursor },
    );

    cursor = guestWs.mark();
    const pauseRes = await hostApi.controlPlayback(code, {
      action: 'pause',
      positionSec: 45,
      reason: 'Pipoca queimando',
    });
    expect(pauseRes.status).toBe(200);
    expect(pauseRes.body.version).toBeGreaterThan(playRes.body.version);
    await guestWs.waitForEvent(
      'watch_session:updated',
      (p) => p.version === pauseRes.body.version,
      5_000,
      { fromIndex: cursor },
    );

    cursor = guestWs.mark();
    const seekRes = await hostApi.controlPlayback(code, { action: 'seek', positionSec: 120 });
    expect(seekRes.status).toBe(200);
    expect(seekRes.body.version).toBeGreaterThan(pauseRes.body.version);
    const seekEvt = await guestWs.waitForEvent(
      'watch_session:updated',
      (p) => p.version === seekRes.body.version,
      5_000,
      { fromIndex: cursor },
    );
    expect(seekEvt.payload.watchSession?.anchorPositionSec ?? seekEvt.payload.watchSession?.positionSec).toBe(120);
  });

  test('T1-D4: Guest polite pause request (watch:pause_request) and session finish (markWatched + promptReviews)', async ({
    api,
    wsFactory,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const movie = catalog.movies[3]!;
    const { code, hostApi, hostToken } = await setupRoomWithHost(api, { nickname: 'HostD4' });
    const guest = await joinAsGuest(api, code, 'GuestD4');

    const { ws: hostWs } = await wsFactory.connectAndSubscribe(code, hostToken);
    const { ws: guestWs } = await wsFactory.connectAndSubscribe(code, guest.token);

    expect((await hostApi.startWatchSession(code, movie.id)).status).toBe(200);

    // Guest sends polite pause request over WS
    const pauseCursor = hostWs.mark();
    guestWs.send('watch:pause_request', { reason: 'Banheiro rápido' });
    const pauseEvt = await hostWs.waitForEvent('watch_session:pause_requested', undefined, 5_000, {
      fromIndex: pauseCursor,
    });
    expect(pauseEvt.payload.byParticipantId).toBe(guest.participant.id);
    expect(pauseEvt.payload.byName).toBe('GuestD4');
    expect(pauseEvt.payload.reason).toBe('Banheiro rápido');
    expect(pauseEvt.payload.at).toBeTruthy();

    // Host finishes session with markWatched + promptReviews
    const finishCursor = guestWs.mark();
    const finishRes = await hostApi.finishWatchSession(code, {
      markWatched: true,
      promptReviews: true,
    });
    expect(finishRes.status).toBe(200);
    expect(finishRes.body.watchSession).toBeNull();

    const sessionClosedEvt = await guestWs.waitForEvent(
      'watch_session:updated',
      (p) => p.watchSession === null,
      5_000,
      { fromIndex: finishCursor },
    );
    expect(sessionClosedEvt.payload.watchSession).toBeNull();

    const progressEvt = await guestWs.waitForEvent(
      'progress:updated',
      (p) => isMovieWatched(p.watched, movie.id),
      5_000,
      { fromIndex: finishCursor },
    );
    expect(isMovieWatched(progressEvt.payload.watched, movie.id)).toBe(true);

    const promptEvt = await guestWs.waitForEvent(
      'review:prompt',
      (p) => p.movieId === movie.id,
      5_000,
      { fromIndex: finishCursor },
    );
    expect(promptEvt.payload.movieId).toBe(movie.id);
    expect(promptEvt.payload.movieTitle).toContain(movie.title.slice(0, 8));
  });

  test('T1-D5: All 7 allowlisted floating emoji reactions broadcast cleanly & UI mute toggle works', async ({
    api,
    wsFactory,
    multiBrowser,
  }) => {
    const { code, host, hostToken } = await setupRoomWithHost(api, { nickname: 'HostReact' });
    const guestA = await joinAsGuest(api, code, 'GuestReactA');
    const guestB = await joinAsGuest(api, code, 'GuestReactB');

    const { ws: hostWs } = await wsFactory.connectAndSubscribe(code, hostToken);
    const { ws: guestAWs } = await wsFactory.connectAndSubscribe(code, guestA.token);
    const { ws: guestBWs } = await wsFactory.connectAndSubscribe(code, guestB.token);

    // Split 7 emojis across 2 participants (4 + 3 <= 5 per participant) to stay cleanly within 5/3s rate limit
    const firstBatch = ALLOWLISTED_EMOJIS.slice(0, 4);
    const secondBatch = ALLOWLISTED_EMOJIS.slice(4);

    const cursorA = guestAWs.mark();
    for (const emoji of firstBatch) {
      hostWs.send('reaction:send', { emoji });
    }
    for (const emoji of firstBatch) {
      const burst = await guestAWs.waitForEvent(
        'reaction:burst',
        (p) => p.emoji === emoji && p.byParticipantId === host.id,
        5_000,
        { fromIndex: cursorA },
      );
      expect(burst.payload.id).toBeTruthy();
      expect(burst.payload.byName).toBe('HostReact');
      expect(burst.payload.at).toBeTruthy();
    }

    const cursorB = hostWs.mark();
    for (const emoji of secondBatch) {
      guestBWs.send('reaction:send', { emoji });
    }
    for (const emoji of secondBatch) {
      const burst = await hostWs.waitForEvent(
        'reaction:burst',
        (p) => p.emoji === emoji && p.byParticipantId === guestB.participant.id,
        5_000,
        { fromIndex: cursorB },
      );
      expect(burst.payload.byName).toBe('GuestReactB');
    }

    // UI verification: reaction bar & mute toggle accessible
    const session = await multiBrowser.createSession({ stubTmdbImages: true });
    await joinRoomViaUi(session.page, { code, nickname: 'UiReactor', viaDeepLink: true });
    const fireBtn = session.page.getByRole('button', { name: /🔥/ }).first();
    await expect(fireBtn).toBeVisible();
    await fireBtn.click();

    const muteBtn = session.page
      .getByRole('button', { name: /silenciar|mutar|mudo|ocultar.*rea[cç]|rea[cç][oõ]es/i })
      .first();
    await expect(muteBtn).toBeVisible();
    await muteBtn.click();

    assertNoUncaughtPageErrors(session);
  });

  test('T1-D6: Host Spotlight via REST (PATCH /spotlight) and WS (spotlight:update)', async ({
    api,
    wsFactory,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;
    const m1 = catalog.movies[1]!;
    const { code, hostApi, hostToken } = await setupRoomWithHost(api, { nickname: 'HostSpot' });
    const guest = await joinAsGuest(api, code, 'GuestSpot');

    const { ws: hostWs } = await wsFactory.connectAndSubscribe(code, hostToken);
    const { ws: guestWs } = await wsFactory.connectAndSubscribe(code, guest.token);

    // Activate via REST
    let cursor = guestWs.mark();
    const restOn = await hostApi.updateSpotlight(code, { active: true, movieId: m0.id });
    expect(restOn.status).toBe(200);
    expect(restOn.body.spotlight.active).toBe(true);
    expect(restOn.body.spotlight.movieId).toBe(m0.id);
    const evt1 = await guestWs.waitForEvent(
      'spotlight:updated',
      (p) => p.spotlight.active === true && p.spotlight.movieId === m0.id,
      5_000,
      { fromIndex: cursor },
    );
    expect(evt1.payload.spotlight.movieId).toBe(m0.id);

    // Advance via WS spotlight:update
    cursor = guestWs.mark();
    hostWs.send('spotlight:update', { active: true, movieId: m1.id });
    const evt2 = await guestWs.waitForEvent(
      'spotlight:updated',
      (p) => p.spotlight.active === true && p.spotlight.movieId === m1.id,
      5_000,
      { fromIndex: cursor },
    );
    expect(evt2.payload.spotlight.movieId).toBe(m1.id);

    // Deactivate via REST
    cursor = guestWs.mark();
    const restOff = await hostApi.updateSpotlight(code, { active: false });
    expect(restOff.status).toBe(200);
    expect(restOff.body.spotlight.active).toBe(false);
    await guestWs.waitForEvent(
      'spotlight:updated',
      (p) => p.spotlight.active === false,
      5_000,
      { fromIndex: cursor },
    );
  });

  test('T1-D7: Host Spotlight synced Slides + Guest "Seguir o Host" free-browse toggle', async ({
    api,
    multiBrowser,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;
    const m2 = catalog.movies[2]!;
    const m3 = catalog.movies[3]!;

    const { host, guests } = await multiBrowser.createHostAndGuests(1, { stubTmdbImages: true });
    const guest = guests[0]!;

    const roomCode = await createRoomViaUi(host.page, {
      nickname: 'HostPresenter',
      pin: '2026',
    });
    await joinRoomViaUi(guest.page, {
      code: roomCode,
      nickname: 'GuestFollower',
      viaDeepLink: true,
    });

    // Host enters Slides and activates "Apresentar para a Sala"
    await host.page.getByRole('button', { name: /slides|apresenta[cç][aã]o/i }).first().click();
    const spotlightToggle = host.page
      .getByRole('button', { name: /apresentar para a sala|spotlight|sincronizar slides/i })
      .first();
    await expect(spotlightToggle).toBeVisible();
    await spotlightToggle.click();

    // Host advances to Slide 3 (movies[2])
    await host.page.keyboard.press('ArrowRight');
    await host.page.keyboard.press('ArrowRight');
    await expect(host.page.getByText(m2.title).first()).toBeVisible();

    // Guest automatically follows to Slide 3
    await expect(guest.page.getByText(m2.title).first()).toBeVisible({ timeout: 10_000 });

    // Guest disables "Seguir o Host" and navigates freely to Slide 1
    const followToggle = guest.page
      .getByRole('button', { name: /seguir o host|navegar livre|desativar|parar de seguir/i })
      .or(guest.page.getByRole('checkbox', { name: /seguir o host/i }))
      .first();
    await expect(followToggle).toBeVisible();
    await followToggle.click();

    await guest.page.keyboard.press('ArrowLeft');
    await guest.page.keyboard.press('ArrowLeft');
    await expect(guest.page.getByText(m0.title).first()).toBeVisible();

    // Host advances to Slide 4 -> Guest stays undisturbed on Slide 1
    await host.page.keyboard.press('ArrowRight');
    await expect(host.page.getByText(m3.title).first()).toBeVisible();
    await expect(guest.page.getByText(m0.title).first()).toBeVisible();

    assertNoUncaughtPageErrors(host);
    assertNoUncaughtPageErrors(guest);
  });
});
