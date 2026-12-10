import {
  fetchDynamicCatalog,
  joinAsGuest,
  setupRoomWithHost,
} from '../../helpers/api-client';
import { expect, test } from '../../helpers/fixtures';
import {
  assertHorizontalOverflowFree,
  assertNoUncaughtPageErrors,
  assertPosterSvgFallbacksHealthy,
  createRoomViaUi,
  getReviewButton,
  getWatchedButton,
  joinRoomViaUi,
} from '../../helpers/ui-helpers';

test.describe('Tier 2 — Group B: Progress Lock, 320px Mobile, Countdown Zero-State, Poster Fallback & A11y', () => {
  test('T2-B1: lockProgress blocks Guest watched & Loki with 403 PROGRESS_LOCKED while allowing seen-before & Host', async ({
    api,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;
    const keyEp = catalog.lokiEpisodes.find((ep) => ep.isKey)!;

    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostLock' });
    const guest = await joinAsGuest(api, code, 'GuestLocked');

    const lockRes = await hostApi.updateSettings(code, { lockProgress: true });
    expect(lockRes.status).toBe(200);
    expect(lockRes.body.settings.lockProgress).toBe(true);

    // Guest blocked on watched & Loki (mode + episodeToggle)
    const guestWatched = await guest.api.setWatched(code, m0.id, true);
    expect(guestWatched.status).toBe(403);
    expect(guestWatched.error?.code).toBe('PROGRESS_LOCKED');

    const guestLokiMode = await guest.api.patchLoki(code, { mode: 'short' });
    expect(guestLokiMode.status).toBe(403);
    expect(guestLokiMode.error?.code).toBe('PROGRESS_LOCKED');

    const guestLokiEp = await guest.api.patchLoki(code, {
      episodeToggle: { id: keyEp.id, watched: true },
    });
    expect(guestLokiEp.status).toBe(403);
    expect(guestLokiEp.error?.code).toBe('PROGRESS_LOCKED');

    // Guest personal "Já vi antes" STILL succeeds
    const guestSeen = await guest.api.setSeenBefore(code, m0.id, true);
    expect(guestSeen.status).toBe(200);

    // Host STILL has full progress & Loki mutation rights
    expect((await hostApi.setWatched(code, m0.id, true)).status).toBe(200);
    expect((await hostApi.patchLoki(code, { mode: 'short' })).status).toBe(200);
  });

  test('T2-B2: 320x568 narrow mobile viewport has zero horizontal overflow across Lobby, Hero, Grid & Modal', async ({
    api,
    multiBrowser,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;
    const { code } = await setupRoomWithHost(api, { nickname: 'HostMobile' });

    const mobile = await multiBrowser.createSession({
      viewport: { width: 320, height: 568 },
      stubTmdbImages: true,
    });

    // 1. Lobby at 320px
    await mobile.page.goto(`/?sala=${encodeURIComponent(code)}`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(mobile.page.getByRole('tab', { name: /entrar/i }).first()).toBeVisible();
    await assertHorizontalOverflowFree(mobile.page);

    // 2. Main marathon view at 320px
    await joinRoomViaUi(mobile.page, { code, nickname: 'MobileGuest', viaDeepLink: true });
    await assertHorizontalOverflowFree(mobile.page);

    // Countdown labels / tiles fit inside 320px width cleanly
    const countdownLabel = mobile.page.getByText(/dias/i).first();
    await expect(countdownLabel).toBeVisible();
    const box = await countdownLabel.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(320);
    }

    // 3. Review modal at 320px
    await getReviewButton(mobile.page, m0.id).click();
    await expect(mobile.page.getByRole('dialog').first()).toBeVisible();
    await assertHorizontalOverflowFree(mobile.page);

    assertNoUncaughtPageErrors(mobile);
  });

  test('T2-B3: Post-release past targetDate renders celebratory countdown zero-state with zero negative numbers', async ({
    api,
    multiBrowser,
  }) => {
    const { code } = await setupRoomWithHost(api, {
      nickname: 'HostPast',
      targetDate: '2020-01-01T00:00:00-03:00',
    });

    const session = await multiBrowser.createSession({ stubTmdbImages: true });
    await joinRoomViaUi(session.page, { code, nickname: 'PastViewer', viaDeepLink: true });

    // Confirm zero negative countdown figures anywhere on the hero/page
    const bodyText = await session.page.locator('body').innerText();
    expect(bodyText).not.toMatch(/-\d+\s*(d|dias|h|horas|m|min|s|seg)/i);
    await expect(
      session.page.getByText(/estreou|chegou|hoje|lan[cç]ado|doomsday.*chegou|00/i).first(),
    ).toBeVisible();

    assertNoUncaughtPageErrors(session);
  });

  test('T2-B4: Poster CDN failure (image.tmdb.org/** aborted) switches cleanly to 13 inline <svg> fallbacks + TMDB footer', async ({
    api,
    multiBrowser,
  }) => {
    const { code } = await setupRoomWithHost(api, { nickname: 'HostCdnDown' });
    const session = await multiBrowser.createSession({ blockTmdbImages: true });

    await joinRoomViaUi(session.page, { code, nickname: 'FallbackGuest', viaDeepLink: true });
    await assertPosterSvgFallbacksHealthy(session.page, 13);

    const footer = session.page.locator('footer').first();
    await expect(footer).toBeVisible();
    await expect(footer).toContainText(/TMDB|The Movie Database/i);

    assertNoUncaughtPageErrors(session);
  });

  test('T2-B5: Core ARIA & modal accessibility audit (single h1, tablist/tabs, dialog/aria-modal, ESC, cancelable Trocar Sala, progressbar, status toast)', async ({
    api,
    multiBrowser,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;

    const session = await multiBrowser.createSession({ stubTmdbImages: true });
    await session.page.goto('/', { waitUntil: 'domcontentloaded' });

    // Lobby tablist + tabs ("Criar Sala", "Entrar na Sala")
    await expect(session.page.getByRole('tablist').first()).toBeVisible();
    await expect(session.page.getByRole('tab', { name: /criar sala/i })).toBeVisible();
    await expect(session.page.getByRole('tab', { name: /entrar na sala/i })).toBeVisible();

    const roomCode = await createRoomViaUi(session.page, {
      nickname: 'A11yHost',
      pin: '2026',
    });

    // Strictly single <h1> on page
    await expect(session.page.locator('h1')).toHaveCount(1);

    // Progressbar ARIA attributes
    const progressBar = session.page.getByRole('progressbar').first();
    await expect(progressBar).toBeVisible();
    expect(await progressBar.getAttribute('aria-valuenow')).not.toBeNull();
    expect(await progressBar.getAttribute('aria-valuemin')).toBe('0');
    expect(await progressBar.getAttribute('aria-valuemax')).toBe('100');

    // Modal uses role="dialog" aria-modal="true" and closes on ESC
    await getReviewButton(session.page, m0.id).click();
    const reviewDialog = session.page.getByRole('dialog').first();
    await expect(reviewDialog).toBeVisible();
    expect(await reviewDialog.getAttribute('aria-modal')).toBe('true');
    await session.page.keyboard.press('Escape');
    await expect(reviewDialog).toHaveCount(0);

    // Cancelable "Trocar Sala" dialog closes on ESC without dropping active room
    const switchRoomBtn = session.page
      .getByRole('button', { name: /trocar.*sala|mudar.*sala/i })
      .first();
    await expect(switchRoomBtn).toBeVisible();
    await switchRoomBtn.click();
    const switchDialog = session.page.getByRole('dialog').first();
    await expect(switchDialog).toBeVisible();
    expect(await switchDialog.getAttribute('aria-modal')).toBe('true');
    await session.page.keyboard.press('Escape');
    await expect(switchDialog).toHaveCount(0);
    await expect(session.page.getByText(roomCode).first()).toBeVisible();

    // Trigger toast feedback and verify role="status" aria-live="polite"
    await getWatchedButton(session.page, m0.id).click();
    const statusLiveRegion = session.page.locator('[role="status"]').first();
    await expect(statusLiveRegion).toBeAttached({ timeout: 5_000 });
    expect(await statusLiveRegion.getAttribute('aria-live')).toBe('polite');

    assertNoUncaughtPageErrors(session);
  });

  test('T2-B6: Input-safe Slides keyboard navigation never changes active slide while typing in text inputs', async ({
    api,
    multiBrowser,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;
    const { code } = await setupRoomWithHost(api, { nickname: 'HostKeySafe' });
    const session = await multiBrowser.createSession({ stubTmdbImages: true });
    await joinRoomViaUi(session.page, { code, nickname: 'GuestKeySafe', viaDeepLink: true });

    // Enter Slides on Movie #1
    await session.page.getByRole('button', { name: /slides|apresenta[cç][aã]o/i }).first().click();
    await expect(session.page.getByText(m0.title).first()).toBeVisible();

    // Open Review modal from Slides and press ArrowRight/ArrowLeft inside textarea
    const slideReviewBtn = getReviewButton(session.page, m0.id)
      .or(session.page.getByRole('button', { name: /avaliar|nota|review/i }))
      .first();
    await expect(slideReviewBtn).toBeVisible();
    await slideReviewBtn.click();

    const dialog = session.page.getByRole('dialog').first();
    await expect(dialog).toBeVisible();
    const textarea = dialog.locator('textarea, input[type="text"]').first();
    await expect(textarea).toBeVisible();
    await textarea.click();
    await textarea.pressSequentially('Testando setas');
    await session.page.keyboard.press('ArrowLeft');
    await session.page.keyboard.press('ArrowRight');
    await session.page.keyboard.press('ArrowRight');

    // Close modal via close/cancel button so Slides stays open and verify slide remained on m0
    const closeBtn = dialog.getByRole('button', { name: /fechar|cancelar|×|x/i }).first();
    await closeBtn.click();
    await expect(dialog).toHaveCount(0);
    await expect(session.page.getByText(m0.title).first()).toBeVisible();

    assertNoUncaughtPageErrors(session);
  });

  test('T2-B7: Unknown movie ID returns 404 MOVIE_NOT_FOUND & invalid Loki payload returns 400 VALIDATION_ERROR', async ({
    api,
  }) => {
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostB7' });

    const badWatched = await hostApi.setWatched(code, 'unknown-movie-999', true);
    expect(badWatched.status).toBe(404);
    expect(badWatched.error?.code).toBe('MOVIE_NOT_FOUND');

    const badSeen = await hostApi.setSeenBefore(code, 'unknown-movie-999', true);
    expect(badSeen.status).toBe(404);
    expect(badSeen.error?.code).toBe('MOVIE_NOT_FOUND');

    const badLokiMode = await hostApi.patchLoki(code, { mode: 'invalid-mode' });
    expect(badLokiMode.status).toBe(400);
    expect(badLokiMode.error?.code).toBe('VALIDATION_ERROR');

    const badLokiEp = await hostApi.patchLoki(code, {
      episodeToggle: { id: 'nonexistent-ep-999', watched: true },
    });
    expect(badLokiEp.status).toBe(400);
    expect(badLokiEp.error?.code).toBe('VALIDATION_ERROR');
  });
});
