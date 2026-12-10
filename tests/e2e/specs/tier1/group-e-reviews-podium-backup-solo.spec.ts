import {
  assertNoSecretLeak,
  fetchDynamicCatalog,
  getActivityEvents,
  getReviewsList,
  getRoomReviewsForMovie,
  isLokiEpisodeWatched,
  isMovieWatched,
  joinAsGuest,
  setupRoomWithHost,
} from '../../helpers/api-client';
import { expect, test } from '../../helpers/fixtures';
import {
  assertNoUncaughtPageErrors,
  createRoomViaUi,
  enterSoloModeIfPrompted,
  getReviewButton,
  getWatchedButton,
  joinRoomViaUi,
  openWithUnreachableApiParam,
} from '../../helpers/ui-helpers';

test.describe('Tier 1 — Group E: Reviews, Podium, Activity Feed, Custom Movies, Backup & Solo', () => {
  test('T1-E1: Review upsert, live averageRating calculation, WS review:updated & delete own review', async ({
    api,
    wsFactory,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const movie = catalog.movies[0]!;
    const { code } = await setupRoomWithHost(api, { nickname: 'HostRev' });
    const guestA = await joinAsGuest(api, code, 'CriticoA');
    const guestB = await joinAsGuest(api, code, 'CriticoB');
    const { ws: guestBWs } = await wsFactory.connectAndSubscribe(code, guestB.token);

    // Guest A -> 5 stars
    const c1 = guestBWs.mark();
    const revA = await guestA.api.upsertReview(code, movie.id, {
      stars: 5,
      comment: 'Obra-prima!',
      hasSpoilers: false,
    });
    expect(revA.status).toBe(200);
    expect(revA.body.averageRating).toBe(5);
    const reviewsA = getReviewsList(revA.body.reviews);
    expect(reviewsA.some((r) => r.stars === 5 && r.comment === 'Obra-prima!')).toBe(true);
    expect(reviewsA[0]?.updatedAt ?? reviewsA[0]?.createdAt).toBeTruthy();

    await guestBWs.waitForEvent('review:updated', (p) => p.movieId === movie.id, 5_000, {
      fromIndex: c1,
    });

    // Guest B -> 3 stars with spoiler -> average 4
    const revB = await guestB.api.upsertReview(code, movie.id, {
      stars: 3,
      comment: 'Final chocante',
      hasSpoilers: true,
    });
    expect(revB.status).toBe(200);
    expect(revB.body.averageRating).toBe(4);

    // Guest A updates to 4 stars -> average 3.5
    const revA2 = await guestA.api.upsertReview(code, movie.id, {
      stars: 4,
      comment: 'Muito bom!',
      hasSpoilers: false,
    });
    expect(revA2.status).toBe(200);
    expect(revA2.body.averageRating).toBe(3.5);

    // Guest B deletes own review -> average returns to 4, Guest A's review remains
    const delB = await guestB.api.deleteReview(code, movie.id);
    expect(delB.status).toBe(200);
    expect(delB.body.averageRating).toBe(4);
    const remaining = getReviewsList(delB.body.reviews);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.stars).toBe(4);
  });

  test('T1-E2: Spoiler-safe Review modal UI (N/200 counter + spoiler blur toggle & reveal)', async ({
    api,
    multiBrowser,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const movie = catalog.movies[0]!;
    const { host, guests } = await multiBrowser.createHostAndGuests(1, { stubTmdbImages: true });
    const guest = guests[0]!;

    const roomCode = await createRoomViaUi(host.page, {
      nickname: 'HostSpoiler',
      pin: '2026',
    });
    await joinRoomViaUi(guest.page, {
      code: roomCode,
      nickname: 'GuestSpoiler',
      viaDeepLink: true,
    });

    // Host opens review modal
    await getReviewButton(host.page, movie.id).click();
    const dialog = host.page.getByRole('dialog').first();
    await expect(dialog).toBeVisible();

    // Select 5 stars
    const star5 = dialog.getByRole('button', { name: /5|cinco|estrela.*5/i }).last();
    await expect(star5).toBeVisible();
    await star5.click();

    const commentText = 'Reviravolta secreta do Doutor Destino';
    const textarea = dialog.locator('textarea').first();
    await expect(textarea).toBeVisible();
    await textarea.fill(commentText);

    // Live character counter shows length / 200
    await expect(
      dialog.getByText(new RegExp(`${commentText.length}\\s*/\\s*200`)),
    ).toBeVisible();

    // Toggle spoiler flag & submit
    const spoilerCheckbox = dialog
      .getByRole('checkbox', { name: /spoiler/i })
      .or(dialog.getByLabel(/spoiler/i))
      .first();
    await expect(spoilerCheckbox).toBeVisible();
    await spoilerCheckbox.check();

    await dialog.getByRole('button', { name: /salvar|enviar|publicar|avaliar/i }).first().click();

    // Guest opens review modal for the same movie -> spoiler masked until clicked
    await getReviewButton(guest.page, movie.id).click();
    const guestDialog = guest.page.getByRole('dialog').first();
    await expect(guestDialog).toBeVisible();

    const revealSpoilerBtn = guestDialog
      .getByRole('button', { name: /spoiler|revelar|mostrar/i })
      .first();
    await expect(revealSpoilerBtn).toBeVisible();
    await revealSpoilerBtn.click();
    await expect(guestDialog.getByText(commentText)).toBeVisible();

    assertNoUncaughtPageErrors(host);
    assertNoUncaughtPageErrors(guest);
  });

  test('T1-E3: Group Podium (GET /podium) rankings, universe averages, awards & Podium modal UI', async ({
    api,
    multiBrowser,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m616 = catalog.movies.find((m) => m.universe === 'Terra-616')!;
    const m10005 = catalog.movies.find((m) => m.universe === 'Terra-10005')!;
    const m828 = catalog.movies.find((m) => m.universe === 'Terra-828')!;

    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'CriticoHost' });
    const guest = await joinAsGuest(api, code, 'CriticoGuest');

    // m616: 5 + 5 = avg 5.0 (Top ranked)
    expect((await hostApi.upsertReview(code, m616.id, { stars: 5, comment: 'Perfeito' })).status).toBe(200);
    expect((await guest.api.upsertReview(code, m616.id, { stars: 5, comment: 'Top 1' })).status).toBe(200);
    // m10005: 5 + 1 = avg 3.0 (Divisive!)
    expect((await hostApi.upsertReview(code, m10005.id, { stars: 5, comment: 'Amei' })).status).toBe(200);
    expect((await guest.api.upsertReview(code, m10005.id, { stars: 1, comment: 'Não curti' })).status).toBe(200);
    // m828: 4 = avg 4.0
    expect((await hostApi.upsertReview(code, m828.id, { stars: 4, comment: 'Muito bom' })).status).toBe(200);

    const podiumRes = await guest.api.getPodium(code);
    expect(podiumRes.status).toBe(200);
    expect(podiumRes.body.rankedMovies.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(podiumRes.body.rankedMovies[0])).toContain(m616.id);

    const universeAvgSize = Array.isArray(podiumRes.body.universeAverages)
      ? podiumRes.body.universeAverages.length
      : Object.keys(podiumRes.body.universeAverages ?? {}).length;
    expect(universeAvgSize).toBeGreaterThanOrEqual(2);

    const awardsSize = Array.isArray(podiumRes.body.awards)
      ? podiumRes.body.awards.length
      : Object.keys(podiumRes.body.awards ?? {}).length;
    expect(awardsSize).toBeGreaterThan(0);

    // Open Pódio da Maratona modal in UI
    const session = await multiBrowser.createSession({ stubTmdbImages: true });
    await joinRoomViaUi(session.page, { code, nickname: 'PodiumViewer', viaDeepLink: true });
    const podiumBtn = session.page.getByRole('button', { name: /p[oó]dio/i }).first();
    await expect(podiumBtn).toBeVisible();
    await podiumBtn.click();

    const podiumDialog = session.page.getByRole('dialog').first();
    await expect(podiumDialog).toBeVisible();
    await expect(podiumDialog.getByText(m616.title).first()).toBeVisible();

    assertNoUncaughtPageErrors(session);
  });

  test('T1-E4: Live Activity Feed (WS activity:appended, UI Feed da Sala & last-50 cap)', async ({
    api,
    wsFactory,
    multiBrowser,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const movie = catalog.movies[0]!;
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostFeed' });
    const guest = await joinAsGuest(api, code, 'GuestFeed');
    const { ws: guestWs } = await wsFactory.connectAndSubscribe(code, guest.token);

    // Trigger real room action and confirm WS activity:appended arrives
    const cursor = guestWs.mark();
    expect((await hostApi.setWatched(code, movie.id, true)).status).toBe(200);
    const activityEvt = await guestWs.waitForEvent('activity:appended', undefined, 5_000, {
      fromIndex: cursor,
    });
    expect(activityEvt.payload.event).toBeTruthy();

    // Generate >50 events and verify snapshot activity list remains capped at <= 50
    for (let i = 0; i < 52; i++) {
      const res = await hostApi.setWatched(code, movie.id, i % 2 === 0);
      expect(res.status).toBe(200);
    }

    const snap = await guest.api.getRoom(code);
    expect(snap.status).toBe(200);
    const events = getActivityEvents(snap.body.room);
    expect(events.length).toBeGreaterThan(0);
    expect(events.length).toBeLessThanOrEqual(50);

    // Open collapsible Feed da Sala in Playwright
    const session = await multiBrowser.createSession({ stubTmdbImages: true });
    await joinRoomViaUi(session.page, { code, nickname: 'FeedReader', viaDeepLink: true });
    const feedBtn = session.page.getByRole('button', { name: /feed|atividade|hist[oó]rico/i }).first();
    await expect(feedBtn).toBeVisible();
    await feedBtn.click();
    await expect(session.page.getByText(/HostFeed/i).first()).toBeVisible();

    assertNoUncaughtPageErrors(session);
  });

  test('T1-E5: Host custom movie creation (201) & deletion (200) with WS movies:updated', async ({
    api,
    wsFactory,
  }) => {
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostCustom' });
    const guest = await joinAsGuest(api, code, 'GuestCustom');
    const { ws: guestWs } = await wsFactory.connectAndSubscribe(code, guest.token);

    const c1 = guestWs.mark();
    const addRes = await hostApi.addMovie(code, {
      title: 'Quarteto Fantástico (2005)',
      shortTitle: 'QF 2005',
      year: 2005,
      minutes: 106,
      universe: 'Terra-10005',
      description: 'Filme bônus clássico da maratona.',
      posterUrl: 'https://image.tmdb.org/t/p/w500/exampleCustomPoster.jpg',
    });
    expect(addRes.status).toBe(201);
    expect(addRes.body.movie.id).toBeTruthy();
    expect(addRes.body.movie.title).toBe('Quarteto Fantástico (2005)');

    const evtAdd = await guestWs.waitForEvent(
      'movies:updated',
      (p) => p.version === addRes.body.version,
      5_000,
      { fromIndex: c1 },
    );
    expect(evtAdd.payload.movies).toHaveLength(14);
    expect(evtAdd.payload.movies.some((m) => m.id === addRes.body.movie.id)).toBe(true);

    // Delete custom movie -> returns to 13 movies
    const c2 = guestWs.mark();
    const delRes = await hostApi.deleteMovie(code, addRes.body.movie.id);
    expect(delRes.status).toBe(200);
    expect(delRes.body.removedMovieId).toBe(addRes.body.movie.id);

    const evtDel = await guestWs.waitForEvent(
      'movies:updated',
      (p) => p.version === delRes.body.version,
      5_000,
      { fromIndex: c2 },
    );
    expect(evtDel.payload.movies).toHaveLength(13);
    expect(evtDel.payload.movies.some((m) => m.id === addRes.body.movie.id)).toBe(false);
  });

  test('T1-E6: Sanitized JSON export (GET /export) & transactional Host import (POST /import)', async ({
    api,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;
    const keyEp = catalog.lokiEpisodes.find((ep) => ep.isKey)!;

    const hostPin = '918273';
    const source = await setupRoomWithHost(api, { nickname: 'SourceHost', hostPin });
    const guest = await joinAsGuest(api, source.code, 'SourceGuest');

    expect((await source.hostApi.setWatched(source.code, m0.id, true)).status).toBe(200);
    expect(
      (
        await source.hostApi.patchLoki(source.code, {
          mode: 'short',
          episodeToggle: { id: keyEp.id, watched: true },
        })
      ).status,
    ).toBe(200);
    const customRes = await source.hostApi.addMovie(source.code, {
      title: 'Bônus Backup Movie',
      year: 2024,
      minutes: 115,
      universe: 'Terra-616',
    });
    expect(customRes.status).toBe(201);
    expect(
      (
        await guest.api.upsertReview(source.code, m0.id, {
          stars: 5,
          comment: 'Restaurado com sucesso!',
        })
      ).status,
    ).toBe(200);

    // Member exports sanitized JSON backup
    const exportRes = await guest.api.exportRoom(source.code);
    expect(exportRes.status).toBe(200);
    assertNoSecretLeak(
      exportRes.body,
      [hostPin, source.hostToken, guest.token],
      'GET /export backup payload',
    );

    // Create fresh room and Host imports backup
    const target = await setupRoomWithHost(api, { nickname: 'TargetHost', hostPin: '5555' });
    const importRes = await target.hostApi.importRoom(target.code, exportRes.body);
    expect(importRes.status).toBe(200);
    expect(importRes.body.version).toBeGreaterThan(target.room.version);

    const restoredRoom = importRes.body.room;
    expect(isMovieWatched(restoredRoom.watched, m0.id)).toBe(true);
    expect(restoredRoom.lokiMode).toBe('short');
    expect(isLokiEpisodeWatched(restoredRoom.lokiEpisodes, keyEp.id)).toBe(true);
    expect(restoredRoom.movies.some((m) => m.title === 'Bônus Backup Movie')).toBe(true);
    expect(
      getRoomReviewsForMovie(restoredRoom, m0.id).some(
        (r) => r.stars === 5 && r.comment === 'Restaurado com sucesso!',
      ),
    ).toBe(true);
  });

  test('T1-E7: Solo / Demo local fallback mode (localStorage persistence) & ?api= unreachable degradation', async ({
    api,
    multiBrowser,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const firstMovie = catalog.movies[0]!;

    // Part 1: Simulated offline backend via route interception
    const soloSession = await multiBrowser.createSession({
      blockApi: true,
      stubTmdbImages: true,
    });
    await soloSession.page.goto('/', { waitUntil: 'domcontentloaded' });
    await enterSoloModeIfPrompted(soloSession.page);

    await expect(soloSession.page.locator('[data-testid^="movie-card-"]')).toHaveCount(13);

    // Toggle watched locally and verify persistence across F5 reload
    const watchBtn = getWatchedButton(soloSession.page, firstMovie.id);
    await expect(watchBtn).toBeVisible();
    await watchBtn.click();

    await expect(soloSession.page.getByRole('progressbar').first()).toBeVisible();
    const progressBeforeReload = Number(
      await soloSession.page.getByRole('progressbar').first().getAttribute('aria-valuenow'),
    );
    expect(progressBeforeReload).toBeGreaterThan(0);

    await soloSession.page.reload({ waitUntil: 'domcontentloaded' });
    await enterSoloModeIfPrompted(soloSession.page);
    const progressAfterReload = Number(
      await soloSession.page.getByRole('progressbar').first().getAttribute('aria-valuenow'),
    );
    expect(progressAfterReload).toBe(progressBeforeReload);
    assertNoUncaughtPageErrors(soloSession);

    // Part 2: Explicit ?api= pointing to a freshly closed ephemeral port degrades cleanly
    const paramSession = await multiBrowser.createSession({ stubTmdbImages: true });
    await openWithUnreachableApiParam(paramSession.page);
    await enterSoloModeIfPrompted(paramSession.page);
    await expect(paramSession.page.locator('[data-testid^="movie-card-"]')).toHaveCount(13);
    assertNoUncaughtPageErrors(paramSession);
  });
});
