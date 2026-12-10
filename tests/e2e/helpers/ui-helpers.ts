import { expect, type Locator, type Page } from '@playwright/test';
import { getKnownRoomInviteKey, rememberRoomInviteKey } from './api-client';
import { allocateFreePort } from './server';

/**
 * Valid 1x1 transparent PNG bytes for deterministic TMDB poster stubbing
 * while still verifying real <img src="https://image.tmdb.org/t/p/w500/..."> attributes.
 */
const VALID_1X1_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

export interface CreateRoomUiOptions {
  nickname: string;
  pin: string;
  code?: string;
  baseUrl?: string;
}

export interface JoinRoomUiOptions {
  code: string;
  nickname: string;
  viaDeepLink?: boolean;
  inviteKey?: string;
  baseUrl?: string;
}

export function getMovieCard(page: Page, movieId: string): Locator {
  return page.getByTestId(`movie-card-${movieId}`);
}

export function getPosterImg(page: Page, movieId: string): Locator {
  return page.getByTestId(`poster-img-${movieId}`);
}

export function getVoteButton(page: Page, movieId: string): Locator {
  return page.getByTestId(`vote-btn-${movieId}`);
}

export function getWatchedButton(page: Page, movieId: string): Locator {
  return page.getByTestId(`watched-btn-${movieId}`);
}

export function getReviewButton(page: Page, movieId: string): Locator {
  return page.getByTestId(`review-btn-${movieId}`);
}

export async function createRoomViaUi(
  page: Page,
  options: CreateRoomUiOptions,
): Promise<string> {
  const targetUrl = options.baseUrl ? `${options.baseUrl.replace(/\/+$/, '')}/` : '/';
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });

  const createTab = page.getByRole('tab', { name: /criar sala/i });
  await expect(createTab).toBeVisible();
  await createTab.click();

  const dialog = page.getByRole('dialog');
  const scope = (await dialog.count()) > 0 ? dialog.first() : page;

  const nicknameInput = scope
    .getByLabel(/apelido|seu nome|nome/i)
    .or(scope.getByPlaceholder(/apelido|seu nome|nome/i))
    .first();
  await expect(nicknameInput).toBeVisible();
  await nicknameInput.fill(options.nickname);

  if (options.code) {
    const codeInput = scope
      .getByLabel(/c[oó]digo.*sala|sala/i)
      .or(scope.getByPlaceholder(/DOOM|c[oó]digo|sala/i))
      .first();
    if ((await codeInput.count()) > 0 && (await codeInput.isVisible())) {
      await codeInput.fill(options.code);
    }
  }

  const pinInput = scope
    .getByLabel(/pin|senha.*host/i)
    .or(scope.getByPlaceholder(/pin|4.*6|d[ií]gitos/i))
    .first();
  await expect(pinInput).toBeVisible();
  await pinInput.fill(options.pin);

  const submitBtn = scope
    .getByRole('button', { name: /criar sala|criar maratona|criar/i })
    .first();
  await expect(submitBtn).toBeVisible();
  const createResPromise = page.waitForResponse(
    (res) =>
      res.url().includes('/api/rooms') &&
      res.request().method() === 'POST' &&
      res.status() === 201,
    { timeout: 12_000 }
  );
  await submitBtn.click();
  try {
    const createRes = await createResPromise;
    const body = (await createRes.json()) as {
      room?: { code?: string };
      inviteKey?: string | null;
    };
    if (body?.room?.code && typeof body?.inviteKey === 'string' && body.inviteKey) {
      rememberRoomInviteKey(body.room.code, body.inviteKey);
    }
  } catch {
    // Ignore if mocked/solo fallback interrupted create response
  }

  await expect(page.locator('[data-testid^="movie-card-"]').first()).toBeVisible({
    timeout: 12_000,
  });

  // Extract room code from URL query/hash or visible room badge when auto-generated.
  const currentUrl = new URL(page.url());
  const fromQuery =
    currentUrl.searchParams.get('sala') ??
    currentUrl.searchParams.get('room') ??
    currentUrl.hash.replace(/^#/, '');
  if (fromQuery && /^[A-Za-z0-9-]+$/.test(fromQuery)) {
    return fromQuery.toUpperCase();
  }
  return (options.code ?? '').toUpperCase();
}

export async function joinRoomViaUi(
  page: Page,
  options: JoinRoomUiOptions,
): Promise<void> {
  const base = options.baseUrl ? options.baseUrl.replace(/\/+$/, '') : '';
  const inviteKey = options.inviteKey ?? getKnownRoomInviteKey(options.code);
  const url = options.viaDeepLink
    ? `${base}/?sala=${encodeURIComponent(options.code)}${
        inviteKey ? `&convite=${encodeURIComponent(inviteKey)}` : ''
      }`
    : `${base}/`;
  await page.goto(url, { waitUntil: 'domcontentloaded' });

  const joinTab = page.getByRole('tab', { name: /entrar na sala|entrar/i });
  if ((await joinTab.count()) > 0 && (await joinTab.first().isVisible())) {
    await joinTab.first().click();
  }

  const dialog = page.getByRole('dialog');
  const scope = (await dialog.count()) > 0 ? dialog.first() : page;

  const codeInput = scope
    .getByLabel(/c[oó]digo.*sala|sala/i)
    .or(scope.getByPlaceholder(/DOOM|c[oó]digo|sala/i))
    .first();
  if ((await codeInput.count()) > 0 && (await codeInput.isVisible())) {
    const existingVal = (await codeInput.inputValue()).trim();
    if (!options.viaDeepLink || existingVal.toUpperCase() !== options.code.toUpperCase()) {
      await codeInput.fill(options.code);
    }
  }

  const nicknameInput = scope
    .getByLabel(/apelido|seu nome|nome/i)
    .or(scope.getByPlaceholder(/apelido|seu nome|nome/i))
    .first();
  await expect(nicknameInput).toBeVisible();
  await nicknameInput.fill(options.nickname);

  const submitBtn = scope.getByRole('button', { name: /entrar na sala|entrar/i }).first();
  await expect(submitBtn).toBeVisible();
  await submitBtn.click();

  await expect(page.locator('[data-testid^="movie-card-"]').first()).toBeVisible({
    timeout: 12_000,
  });
}

export async function enterSoloModeIfPrompted(page: Page): Promise<void> {
  const soloButton = page
    .getByRole('button', { name: /modo solo|solo|demo|offline|continuar local/i })
    .first();
  if ((await soloButton.count()) > 0 && (await soloButton.isVisible())) {
    await soloButton.click();
  }
  await expect(page.locator('[data-testid^="movie-card-"]').first()).toBeVisible({
    timeout: 12_000,
  });
}

export async function assertHorizontalOverflowFree(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth} (innerWidth=${metrics.innerWidth})`,
  ).toBeLessThanOrEqual(metrics.clientWidth);
}

export async function enableOfflineBackendSimulation(page: Page): Promise<void> {
  await page.route('**/api/**', (route) => route.abort('connectionrefused'));
  await page.route('**/ws*', (route) => route.abort('connectionrefused'));
}

export async function disableOfflineBackendSimulation(page: Page): Promise<void> {
  await page.unroute('**/api/**');
  await page.unroute('**/ws*');
}

/**
 * Navigates to the SPA with ?api= pointing to a freshly closed ephemeral high port
 * (avoiding Chromium's ERR_UNSAFE_PORT on port 1) for deterministic offline fallback testing.
 */
export async function openWithUnreachableApiParam(
  page: Page,
  baseUrl?: string,
): Promise<{ closedApiUrl: string }> {
  const closedPort = await allocateFreePort('127.0.0.1');
  const closedApiUrl = `http://127.0.0.1:${closedPort}`;
  const prefix = baseUrl ? baseUrl.replace(/\/+$/, '') : '';
  await page.goto(`${prefix}/?api=${encodeURIComponent(closedApiUrl)}`, {
    waitUntil: 'domcontentloaded',
  });
  return { closedApiUrl };
}

export async function blockTmdbPosters(page: Page): Promise<void> {
  await page.route('https://image.tmdb.org/**', (route) => route.abort('failed'));
}

export async function stubTmdbPostersWithValidPng(page: Page): Promise<void> {
  await page.route('https://image.tmdb.org/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'image/png',
      body: VALID_1X1_PNG,
    }),
  );
}

export async function assertPosterSvgFallbacksHealthy(
  page: Page,
  expectedMinCards = 13,
): Promise<void> {
  const cards = page.locator('[data-testid^="movie-card-"]');
  await expect(cards).toHaveCount(expectedMinCards, { timeout: 10_000 });

  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const brokenVisibleImgs = Array.from(document.querySelectorAll('img')).filter((img) => {
            const style = window.getComputedStyle(img);
            const rect = img.getBoundingClientRect();
            const isVisible =
              style.display !== 'none' &&
              style.visibility !== 'hidden' &&
              Number.parseFloat(style.opacity) > 0 &&
              rect.width > 0 &&
              rect.height > 0;
            return isVisible && (!img.complete || img.naturalWidth === 0);
          });
          return brokenVisibleImgs.length;
        }),
      {
        timeout: 10_000,
        message: 'Expected zero broken visible <img> elements after TMDB CDN failure',
      },
    )
    .toBe(0);

  for (let i = 0; i < expectedMinCards; i++) {
    const svg = cards.nth(i).locator('svg').first();
    await expect(svg).toBeVisible();
  }
}

export function assertNoUncaughtPageErrors(session: {
  pageErrors: Error[];
}): void {
  expect(
    session.pageErrors.map((e) => e.message),
    'Expected zero uncaught browser pageerror exceptions',
  ).toEqual([]);
}

export async function assertNoXssExecuted(page: Page): Promise<void> {
  const xssValue = await page.evaluate(
    () => (window as unknown as { __xss?: unknown }).__xss,
  );
  expect(xssValue, 'Stored XSS payload executed on window.__xss!').toBeUndefined();
}

export async function openHostPanelIfToggleExists(page: Page): Promise<void> {
  const hostBtn = page
    .getByRole('button', { name: /painel.*host|modo host|controles.*host|host/i })
    .first();
  if ((await hostBtn.count()) > 0 && (await hostBtn.isVisible())) {
    const expanded = await hostBtn.getAttribute('aria-expanded');
    if (expanded === 'false' || expanded === null) {
      await hostBtn.click();
    }
  }
}
