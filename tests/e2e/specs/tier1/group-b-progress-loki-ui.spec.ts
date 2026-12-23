import {
  fetchDynamicCatalog,
  getWatchedAttributionText,
  isLokiEpisodeWatched,
  isMovieWatched,
  isSeenBeforeByParticipant,
  joinAsGuest,
  setupRoomWithHost,
} from '../../helpers/api-client';
import { expect, test } from '../../helpers/fixtures';
import {
  assertNoUncaughtPageErrors,
  getMovieCard,
  getPosterImg,
  joinRoomViaUi,
} from '../../helpers/ui-helpers';

test.describe('Tier 1 — Group B: Shared Progress, Loki 12/5, Filters, Slides, Posters & Countdown', () => {
  test('T1-B1: Watched toggle, actor attribution & WS progress:updated broadcast', async ({
    api,
    wsFactory,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const movie = catalog.movies[0]!;
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostTony' });
    const guest = await joinAsGuest(api, code, 'GuestSteve');
    const { ws: guestWs } = await wsFactory.connectAndSubscribe(code, guest.token);

    // Mark watched -> true
    const cursor1 = guestWs.mark();
    const markRes = await hostApi.setWatched(code, movie.id, true);
    expect(markRes.status).toBe(200);
    expect(isMovieWatched(markRes.body.watched, movie.id)).toBe(true);
    expect(getWatchedAttributionText(markRes.body.watched, movie.id)).toContain('HostTony');

    const evt1 = await guestWs.waitForEvent(
      'progress:updated',
      (p) => p.version === markRes.body.version,
      5_000,
      { fromIndex: cursor1 },
    );
    expect(isMovieWatched(evt1.payload.watched, movie.id)).toBe(true);

    // Mark watched -> false
    const cursor2 = guestWs.mark();
    const unmarkRes = await hostApi.setWatched(code, movie.id, false);
    expect(unmarkRes.status).toBe(200);
    expect(unmarkRes.body.version).toBeGreaterThan(markRes.body.version);
    expect(isMovieWatched(unmarkRes.body.watched, movie.id)).toBe(false);

    const evt2 = await guestWs.waitForEvent(
      'progress:updated',
      (p) => p.version === unmarkRes.body.version,
      5_000,
      { fromIndex: cursor2 },
    );
    expect(isMovieWatched(evt2.payload.watched, movie.id)).toBe(false);
  });

  test('T1-B2: Loki Full (12 eps / 39h 10min) vs Enxuto (5 key eps / 33h 30min) & proportional ARIA progressbar', async ({
    api,
    multiBrowser,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const keyEpisodes = catalog.lokiEpisodes.filter((ep) => ep.isKey);
    expect(keyEpisodes.length).toBe(5);
    const ep1 = keyEpisodes[0]!;
    const ep2 = keyEpisodes[1]!;
    const ep3 = keyEpisodes[2]!;

    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostLoki' });

    // Start in Full mode and watch 3 key episodes (strictly higher % in Enxuto under any rounding)
    const fullRes = await hostApi.patchLoki(code, { mode: 'full' });
    expect(fullRes.status).toBe(200);
    expect(fullRes.body.lokiMode).toBe('full');

    for (const ep of [ep1, ep2, ep3]) {
      const epRes = await hostApi.patchLoki(code, {
        episodeToggle: { id: ep.id, watched: true },
      });
      expect(epRes.status).toBe(200);
      expect(isLokiEpisodeWatched(epRes.body.lokiEpisodes, ep.id)).toBe(true);
    }

    // Inspect live UI KPIs and role="progressbar" in Full mode
    const session = await multiBrowser.createSession({ stubTmdbImages: true });
    await joinRoomViaUi(session.page, { code, nickname: 'ViewerLoki', viaDeepLink: true });

    await expect(session.page.getByText(/39h\s*10m/i).first()).toBeVisible();
    const progressBar = session.page.getByRole('progressbar').first();
    await expect(progressBar).toBeVisible();
    expect(await progressBar.getAttribute('aria-valuemin')).toBe('0');
    expect(await progressBar.getAttribute('aria-valuemax')).toBe('100');

    const fullVal = Number(await progressBar.getAttribute('aria-valuenow'));
    expect(fullVal).toBeGreaterThan(0);

    // Switch to Enxuto (short) mode -> total drops to 33h 30min and proportional percentage strictly rises
    const shortRes = await hostApi.patchLoki(code, { mode: 'short' });
    expect(shortRes.status).toBe(200);
    expect(shortRes.body.lokiMode).toBe('short');

    await expect(session.page.getByText(/33h\s*30m/i).first()).toBeVisible();
    await expect
      .poll(async () => Number(await progressBar.getAttribute('aria-valuenow')), {
        timeout: 8_000,
      })
      .toBeGreaterThan(fullVal);

    assertNoUncaughtPageErrors(session);
  });

  test('T1-B3: Personal "Já vi antes" indicator is independent of group watched & other members', async ({
    api,
    wsFactory,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const movie = catalog.movies[1]!;
    const { code } = await setupRoomWithHost(api, { nickname: 'HostB3' });
    const guestA = await joinAsGuest(api, code, 'VeteranoA');
    const guestB = await joinAsGuest(api, code, 'NovatoB');
    const { ws: guestBWs } = await wsFactory.connectAndSubscribe(code, guestB.token);

    const cursor = guestBWs.mark();
    const setRes = await guestA.api.setSeenBefore(code, movie.id, true);
    expect(setRes.status).toBe(200);
    expect(isSeenBeforeByParticipant(setRes.body.seenBefore, movie.id, guestA.participant.id)).toBe(
      true,
    );
    expect(isSeenBeforeByParticipant(setRes.body.seenBefore, movie.id, guestB.participant.id)).toBe(
      false,
    );

    const evt = await guestBWs.waitForEvent(
      'progress:updated',
      (p) => p.version === setRes.body.version,
      5_000,
      { fromIndex: cursor },
    );
    expect(isMovieWatched(evt.payload.watched, movie.id)).toBe(false);
    expect(
      isSeenBeforeByParticipant(evt.payload.seenBefore, movie.id, guestA.participant.id),
    ).toBe(true);

    // Unset personal flag
    const unsetRes = await guestA.api.setSeenBefore(code, movie.id, false);
    expect(unsetRes.status).toBe(200);
    expect(
      isSeenBeforeByParticipant(unsetRes.body.seenBefore, movie.id, guestA.participant.id),
    ).toBe(false);
  });

  test('T1-B4: Universe filters, status filters, text search & sort controls in Grid view', async ({
    api,
    multiBrowser,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const watchedMovie = catalog.movies[0]!;
    const targetUniverse = 'Terra-10005';
    const expectedUniverseMovies = catalog.movies.filter((m) => m.universe === targetUniverse);
    expect(expectedUniverseMovies.length).toBeGreaterThan(0);

    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostFilter' });
    expect((await hostApi.setWatched(code, watchedMovie.id, true)).status).toBe(200);

    const session = await multiBrowser.createSession({ stubTmdbImages: true });
    await joinRoomViaUi(session.page, { code, nickname: 'FilterGuest', viaDeepLink: true });

    const allCards = session.page.locator('[data-testid^="movie-card-"]');
    await expect(allCards).toHaveCount(14);

    // Filter by universe
    const universeBtn = session.page
      .getByRole('button', { name: new RegExp(targetUniverse, 'i') })
      .first();
    await expect(universeBtn).toBeVisible();
    await universeBtn.click();
    await expect(allCards).toHaveCount(expectedUniverseMovies.length);

    // Reset universe filter to All
    const allUniverseBtn = session.page.getByRole('button', { name: /todos/i }).first();
    await allUniverseBtn.click();
    await expect(allCards).toHaveCount(14);

    // Filter by status (Assistidos)
    const watchedFilter = session.page.getByRole('button', { name: /^assistidos$/i }).first();
    await expect(watchedFilter).toBeVisible();
    await watchedFilter.click();
    await expect(allCards).toHaveCount(1);
    await expect(getMovieCard(session.page, watchedMovie.id)).toBeVisible();

    // Reset status filter & search by text
    const resetStatusBtn = session.page.getByRole('button', { name: /todos/i }).first();
    await resetStatusBtn.click();

    const searchInput = session.page
      .getByRole('searchbox')
      .or(session.page.getByPlaceholder(/buscar|pesquisar|filtrar/i))
      .first();
    await expect(searchInput).toBeVisible();
    await searchInput.fill('Loki');
    await expect(allCards).toHaveCount(1);
    await expect(session.page.getByText(/loki/i).first()).toBeVisible();
    await searchInput.fill('');
    await expect(allCards).toHaveCount(14);

    // Switch sort order (runtime / duração) and verify rendered card order updates
    const sortSelect = session.page
      .getByRole('combobox')
      .or(session.page.getByLabel(/ordenar|ordem/i))
      .first();
    await expect(sortSelect).toBeVisible();
    const initialOrder = await allCards.evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-testid')),
    );
    const options = await sortSelect.locator('option').allTextContents();
    const runtimeOpt = options.find((o) => /dura[cç][aã]o|tempo|curto|longo|nota/i.test(o));
    expect(runtimeOpt).toBeTruthy();
    await sortSelect.selectOption({ label: runtimeOpt! });
    const sortedOrder = await allCards.evaluateAll((els) =>
      els.map((el) => el.getAttribute('data-testid')),
    );
    expect(sortedOrder).toHaveLength(14);
    expect(sortedOrder).not.toEqual(initialOrder);

    assertNoUncaughtPageErrors(session);
  });

  test('T1-B5: Presentation Slides mode & keyboard navigation (ArrowRight, ArrowLeft, dot, Escape)', async ({
    api,
    multiBrowser,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const { code } = await setupRoomWithHost(api, { nickname: 'HostSlides' });
    const session = await multiBrowser.createSession({ stubTmdbImages: true });
    await joinRoomViaUi(session.page, { code, nickname: 'GuestSlides', viaDeepLink: true });

    const slidesToggle = session.page
      .getByRole('button', { name: /^slides$|^apresenta[cç][aã]o$/i })
      .first();
    await expect(slidesToggle).toBeVisible();
    await slidesToggle.click();

    // Slide 1 visible
    const m0 = catalog.movies[0]!;
    const m1 = catalog.movies[1]!;
    const m4 = catalog.movies[4]!;
    await expect(session.page.getByText(m0.title).first()).toBeVisible();

    // ArrowRight -> Slide 2
    await session.page.keyboard.press('ArrowRight');
    await expect(session.page.getByText(m1.title).first()).toBeVisible();

    // ArrowLeft -> Slide 1
    await session.page.keyboard.press('ArrowLeft');
    await expect(session.page.getByText(m0.title).first()).toBeVisible();

    // Click ARIA slide dot 5 (1-indexed label or 5th slide button)
    const slideDots = session.page.locator(
      '[aria-label*="slide" i], [aria-label*="filme" i], [role="tablist"] [role="tab"]',
    );
    const dotCount = await slideDots.count();
    expect(dotCount).toBeGreaterThanOrEqual(5);
    await slideDots.nth(4).click();
    await expect(session.page.getByText(m4.title).first()).toBeVisible();

    // Escape returns to Grid
    await session.page.keyboard.press('Escape');
    await expect(session.page.locator('[data-testid^="movie-card-"]')).toHaveCount(14);

    assertNoUncaughtPageErrors(session);
  });

  test('T1-B6: Verified TMDB posters render with proper src/alt and footer includes TMDB attribution', async ({
    api,
    multiBrowser,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const { code } = await setupRoomWithHost(api, { nickname: 'HostPosters' });
    const session = await multiBrowser.createSession({ stubTmdbImages: true });
    await joinRoomViaUi(session.page, { code, nickname: 'PosterViewer', viaDeepLink: true });

    for (const movie of catalog.movies) {
      const img = getPosterImg(session.page, movie.id);
      await expect(img).toBeVisible();
      const src = await img.getAttribute('src');
      const alt = await img.getAttribute('alt');
      expect(src).toMatch(/^https:\/\/image\.tmdb\.org\/t\/p\/w500\/.+/);
      expect(alt?.toLowerCase()).toContain(movie.title.toLowerCase().slice(0, 8));
      const loaded = await img.evaluate(
        (el: HTMLImageElement) => el.complete && el.naturalWidth > 0,
      );
      expect(loaded).toBe(true);
    }

    // Footer includes TMDB attribution
    const footer = session.page.locator('footer').first();
    await expect(footer).toBeVisible();
    await expect(footer).toContainText(/TMDB|The Movie Database/i);

    assertNoUncaughtPageErrors(session);
  });

  test('T1-B7: Configurable Brasília countdown & room settings sync via REST, WS & UI', async ({
    api,
    wsFactory,
    multiBrowser,
  }) => {
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostCountdown' });
    const guest = await joinAsGuest(api, code, 'GuestCountdown');
    const { ws: guestWs } = await wsFactory.connectAndSubscribe(code, guest.token);

    const session = await multiBrowser.createSession({ stubTmdbImages: true });
    await joinRoomViaUi(session.page, { code, nickname: 'CountdownViewer', viaDeepLink: true });

    const cursor = guestWs.mark();
    const futureDate = '2099-12-18T00:00:00-03:00';
    const customTitle = 'Contagem Doomsday 2099';
    const res = await hostApi.updateSettings(code, {
      targetDate: futureDate,
      title: customTitle,
    });
    expect(res.status).toBe(200);
    expect(res.body.settings.targetDate).toContain('2099-12-18');
    expect(res.body.settings.title).toBe(customTitle);

    const evt = await guestWs.waitForEvent(
      'settings:updated',
      (p) => p.version === res.body.version,
      5_000,
      { fromIndex: cursor },
    );
    expect(evt.payload.settings.title).toBe(customTitle);

    await expect(session.page.getByText(customTitle).first()).toBeVisible();
    // Hero displays collaborative watchlist badge and catalog duration without negative digits
    await expect(session.page.getByText(/watchlist colaborativa/i).first()).toBeVisible();
    const heroText = await session.page.locator('header, section, main').first().innerText();
    expect(heroText).not.toMatch(/-\d+\s*(d|dias|h|horas|min|seg)/i);

    assertNoUncaughtPageErrors(session);
  });
});
