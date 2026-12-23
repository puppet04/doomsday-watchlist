import {
  ApiClient,
  fetchDynamicCatalog,
  findMovieByTitleMatch,
  isLokiEpisodeWatched,
  isMovieWatched,
  getRoomReviewsForMovie,
  joinAsGuest,
  setupRoomWithHost,
  uniqueRoomCode,
} from '../../helpers/api-client';
import { expect, test } from '../../helpers/fixtures';
import { CURATED_UNIVERSES } from '../../helpers/types';
import {
  assertNoUncaughtPageErrors,
  createRoomViaUi,
  joinRoomViaUi,
} from '../../helpers/ui-helpers';

test.describe('Tier 1 — Group A: Core Catalog, Lobby, Session, Auth & Resilience', () => {
  test('T1-A1: GET /api/health returns persistence and warning flags contract', async ({ api }) => {
    const res = await api.getHealth();
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(typeof res.body.serverTime).toBe('number');
    expect(res.body.serverTime).toBeGreaterThan(1_700_000_000_000);
    expect(['sqlite', 'turso']).toContain(res.body.dbMode);
    expect(typeof res.body.persistent).toBe('boolean');
    expect(typeof res.body.ephemeralWarning).toBe('boolean');
    expect(res.body.persistent).toBe(!res.body.ephemeralWarning);
    expect(typeof res.body.tmdbEnabled).toBe('boolean');

    // In default local managed E2E mode (RENDER & TMDB_API_KEY stripped), SQLite file is persistent.
    if (!process.env.E2E_BASE_URL) {
      expect(res.body.dbMode).toBe('sqlite');
      expect(res.body.persistent).toBe(true);
      expect(res.body.ephemeralWarning).toBe(false);
      expect(res.body.tmdbEnabled).toBe(false);
    }
  });

  test('T1-A2: GET /api/catalog/doomsday exposes 14 curated titles, 4 universes, verified TMDB URLs & 12 Loki eps', async ({
    api,
  }) => {
    const res = await api.getCatalog();
    expect(res.status).toBe(200);

    const { movies, lokiEpisodes, defaultTargetDate } = res.body;
    expect(movies).toHaveLength(14);
    expect(lokiEpisodes).toHaveLength(12);
    expect(lokiEpisodes.filter((ep) => ep.isKey)).toHaveLength(5);
    expect(defaultTargetDate).toBe('2027-12-17T00:00:00-03:00');

    // Verify all 4 canonical universes appear and every title has a verified TMDB w500 poster URL.
    const universes = new Set(movies.map((m) => m.universe));
    for (const expectedUniverse of CURATED_UNIVERSES) {
      expect(universes.has(expectedUniverse)).toBe(true);
    }
    for (const movie of movies) {
      expect(movie.id.length).toBeGreaterThan(0);
      expect(movie.title.length).toBeGreaterThan(0);
      expect(movie.minutes).toBeGreaterThan(0);
      expect(movie.posterUrl).toMatch(/^https:\/\/image\.tmdb\.org\/t\/p\/w500\/.+/);
    }

    // Verify canonical marathon runtime totals: Full = 39h 10min (2350m), Enxuto = 33h 30min (2010m).
    const fullMinutes = movies.reduce((sum, m) => sum + m.minutes, 0);
    expect(fullMinutes).toBe(2350);
    const lokiMovie = findMovieByTitleMatch(movies, /loki/i);
    expect(lokiMovie).toBeDefined();
    expect(lokiMovie?.minutes).toBe(580);
    const enxutoMinutes = fullMinutes - 580 + 240;
    expect(enxutoMinutes).toBe(2010);
  });

  test('T1-A3: Room creation (auto & custom code), exists check, join & room snapshot', async ({
    api,
  }) => {
    // 1. Auto-generated room code
    const autoRes = await api.createRoom({
      nickname: 'VictorAuto',
      hostPin: '2026',
    });
    expect(autoRes.status).toBe(201);
    expect(autoRes.body.room.code).toMatch(/^[A-Z0-9-]{3,16}$/);
    expect(autoRes.body.participant.isHost).toBe(true);
    expect(autoRes.body.token.length).toBeGreaterThan(10);

    // 2. Custom room code
    const customCode = uniqueRoomCode('A3');
    const customRes = await api.createRoom({
      code: customCode,
      nickname: 'HostDoom',
      hostPin: '4321',
    });
    expect(customRes.status).toBe(201);
    expect(customRes.body.room.code).toBe(customCode);
    expect(customRes.body.participant.isHost).toBe(true);

    // 3. Exists check (existing + unused)
    const existsYes = await api.roomExists(customCode);
    expect(existsYes.status).toBe(200);
    expect(existsYes.body.exists).toBe(true);

    const existsNo = await api.roomExists(uniqueRoomCode('NO'));
    expect(existsNo.status).toBe(200);
    expect(existsNo.body.exists).toBe(false);

    // 4. Member join & authenticated snapshot
    const joinRes = await api.joinRoom(customCode, { nickname: 'GuestReed' });
    expect(joinRes.status).toBe(200);
    expect(joinRes.body.participant.isHost).toBe(false);
    expect(joinRes.body.participant.id).not.toBe(customRes.body.participant.id);
    expect(joinRes.body.token.length).toBeGreaterThan(10);

    const snapshotRes = await api.withToken(joinRes.body.token).getRoom(customCode);
    expect(snapshotRes.status).toBe(200);
    expect(snapshotRes.body.room.code).toBe(customCode);
    expect(typeof snapshotRes.body.serverTime).toBe('number');
    expect(snapshotRes.body.room.participants.map((p) => p.nickname)).toEqual(
      expect.arrayContaining(['HostDoom', 'GuestReed']),
    );
  });

  test('T1-A4: Member profile update (PATCH /me) and session resumeToken identity preservation', async ({
    api,
  }) => {
    const { code } = await setupRoomWithHost(api, { nickname: 'HostA4' });
    const guest = await joinAsGuest(api, code, 'BrunoInicial');

    const patchRes = await guest.api.updateMe(code, {
      nickname: 'BrunoAtualizado',
      avatarColor: '#10b981',
    });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.participant.id).toBe(guest.participant.id);
    expect(patchRes.body.participant.nickname).toBe('BrunoAtualizado');
    expect(patchRes.body.participant.avatarColor).toBe('#10b981');

    // Re-join with resumeToken preserves identical participantId
    const resumeRes = await api.joinRoom(code, {
      nickname: 'BrunoAtualizado',
      resumeToken: guest.token,
    });
    expect(resumeRes.status).toBe(200);
    expect(resumeRes.body.participant.id).toBe(guest.participant.id);
    expect(resumeRes.body.participant.nickname).toBe('BrunoAtualizado');
  });

  test('T1-A5: Host PIN auth, leave Host mode, forbidden enforcement & re-enter Host mode', async ({
    api,
  }) => {
    const hostPin = '4829';
    const { code } = await setupRoomWithHost(api, { nickname: 'HostOrig', hostPin });
    const guest = await joinAsGuest(api, code, 'CoHost');

    // Authenticate with valid PIN
    const authRes = await guest.api.hostAuth(code, hostPin);
    expect(authRes.status).toBe(200);
    expect(authRes.body.isHost).toBe(true);

    // Can now execute Host-only settings update
    const okSettings = await guest.api.updateSettings(code, { title: 'Maratona Elevada' });
    expect(okSettings.status).toBe(200);
    expect(okSettings.body.settings.title).toBe('Maratona Elevada');

    // Leave Host mode
    const leaveRes = await guest.api.hostLeave(code);
    expect(leaveRes.status).toBe(200);
    expect(leaveRes.body.isHost).toBe(false);

    // Host-only endpoint is immediately rejected
    const forbiddenRes = await guest.api.updateSettings(code, { title: 'Sem Permissão' });
    expect(forbiddenRes.status).toBe(403);
    expect(forbiddenRes.error?.code).toBe('FORBIDDEN_HOST_ONLY');

    // Re-enter Host mode cleanly
    const reAuthRes = await guest.api.hostAuth(code, hostPin);
    expect(reAuthRes.status).toBe(200);
    expect(reAuthRes.body.isHost).toBe(true);

    const okAgain = await guest.api.updateSettings(code, { title: 'Voltei Host' });
    expect(okAgain.status).toBe(200);
  });

  test('T1-A6: Lobby create/join UI, ?sala= deep link & F5 reload session persistence', async ({
    multiBrowser,
  }) => {
    const { host, guests } = await multiBrowser.createHostAndGuests(1, {
      stubTmdbImages: true,
    });
    const guest = guests[0]!;
    const roomCode = uniqueRoomCode('UI');

    await createRoomViaUi(host.page, {
      code: roomCode,
      nickname: 'HostVictor',
      pin: '1357',
    });

    // Verify Host badge / room code visible on Host UI
    await expect(host.page.getByText(roomCode)).toBeVisible();

    // Guest joins via ?sala= deep link
    await joinRoomViaUi(guest.page, {
      code: roomCode,
      nickname: 'GuestAna',
      viaDeepLink: true,
    });
    await expect(guest.page.getByText(roomCode)).toBeVisible();

    // Guest reloads (F5) -> session persists with zero Lobby re-prompt
    await guest.page.reload({ waitUntil: 'domcontentloaded' });
    await expect(guest.page.locator('[data-testid^="movie-card-"]').first()).toBeVisible({
      timeout: 10_000,
    });
    await expect(guest.page.getByRole('tab', { name: /criar sala/i })).toHaveCount(0);
    await expect(guest.page.getByText('GuestAna').first()).toBeVisible();

    // Host reloads (F5) -> retains session & Host crown/controls
    await host.page.reload({ waitUntil: 'domcontentloaded' });
    await expect(host.page.locator('[data-testid^="movie-card-"]').first()).toBeVisible({
      timeout: 10_000,
    });
    await expect(host.page.getByRole('tab', { name: /criar sala/i })).toHaveCount(0);
    await expect(host.page.getByText(/♛|host/i).first()).toBeVisible();

    assertNoUncaughtPageErrors(host);
    assertNoUncaughtPageErrors(guest);
  });

  test('T1-A7: Local SQLite zero-reset persistence across real server SIGTERM restart', async ({
    spawnServer,
  }) => {
    const srv1 = await spawnServer();
    expect(srv1.health.status).toBe('ok');
    expect(srv1.health.dbMode).toBe('sqlite');
    expect(srv1.health.persistent).toBe(true);
    expect(srv1.health.ephemeralWarning).toBe(false);

    const api1 = new ApiClient(srv1.baseUrl);
    const catalog = await fetchDynamicCatalog(api1);
    const firstMovie = catalog.movies[0]!;
    const keyLokiEp = catalog.lokiEpisodes.find((ep) => ep.isKey)!;

    const hostPin = '7391';
    const { code, hostApi, hostToken } = await setupRoomWithHost(api1, {
      nickname: 'HostPersist',
      hostPin,
    });

    // Mutate room across watched, Loki episode & review
    expect((await hostApi.setWatched(code, firstMovie.id, true)).status).toBe(200);
    expect(
      (
        await hostApi.patchLoki(code, {
          episodeToggle: { id: keyLokiEp.id, watched: true },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await hostApi.upsertReview(code, firstMovie.id, {
          stars: 5,
          comment: 'Sobrevive ao restart!',
          hasSpoilers: false,
        })
      ).status,
    ).toBe(200);

    // Real SIGTERM stop + fresh process launch against identical DATABASE_PATH & TOKEN_SECRET
    const srv2 = await srv1.restart();
    expect(srv2.pid).not.toBe(srv1.pid);
    expect(srv2.databasePath).toBe(srv1.databasePath);

    const api2 = new ApiClient(srv2.baseUrl);
    const resumedHostApi = api2.withToken(hostToken);

    // Verify existing HMAC token + all room state survived intact
    const snapRes = await resumedHostApi.getRoom(code);
    expect(snapRes.status).toBe(200);
    expect(isMovieWatched(snapRes.body.room.watched, firstMovie.id)).toBe(true);
    expect(isLokiEpisodeWatched(snapRes.body.room.lokiEpisodes, keyLokiEp.id)).toBe(true);

    const movieReviews = getRoomReviewsForMovie(snapRes.body.room, firstMovie.id);
    expect(movieReviews.some((r) => r.stars === 5 && r.comment === 'Sobrevive ao restart!')).toBe(
      true,
    );

    // Verify scrypt Host PIN hash also survived restart
    const guestAfterRestart = await joinAsGuest(api2, code, 'GuestAfterRestart');
    const authAfterRestart = await guestAfterRestart.api.hostAuth(code, hostPin);
    expect(authAfterRestart.status).toBe(200);
    expect(authAfterRestart.body.isHost).toBe(true);
  });

  test('T1-A8: WS first-frame auth (room:subscribe -> room:snapshot) and time:ping/pong', async ({
    api,
    wsFactory,
  }) => {
    const { code, hostToken } = await setupRoomWithHost(api, { nickname: 'HostWs' });

    const ws = await wsFactory.connect();
    expect(ws.url).not.toContain('token=');

    const snapshotEvt = await ws.subscribe(code, hostToken);
    expect(snapshotEvt.type).toBe('room:snapshot');
    expect(snapshotEvt.payload.room.code).toBe(code);
    expect(snapshotEvt.payload.room.movies).toHaveLength(14);
    expect(typeof snapshotEvt.payload.serverTime).toBe('number');

    const sentAt = Date.now();
    const cursor = ws.mark();
    ws.send('time:ping', { clientSentAt: sentAt });
    const pong = await ws.waitForEvent('time:pong', (p) => p.clientSentAt === sentAt, 5_000, {
      fromIndex: cursor,
    });
    expect(pong.payload.clientSentAt).toBe(sentAt);
    expect(typeof pong.payload.serverTime).toBe('number');
    expect(pong.payload.serverTime).toBeGreaterThan(1_700_000_000_000);
  });
});
