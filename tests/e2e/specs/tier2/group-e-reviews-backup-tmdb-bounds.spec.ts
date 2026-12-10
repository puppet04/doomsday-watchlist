import {
  assertNoSecretLeak,
  fetchDynamicCatalog,
  getRoomReviewsForMovie,
  isMovieWatched,
  joinAsGuest,
  setupRoomWithHost,
} from '../../helpers/api-client';
import { expect, test } from '../../helpers/fixtures';
import {
  assertNoUncaughtPageErrors,
  assertNoXssExecuted,
  createRoomViaUi,
  getReviewButton,
  joinRoomViaUi,
} from '../../helpers/ui-helpers';

test.describe('Tier 2 — Group E: Review Bounds, Isolation, Secret Scan, Backup Errors, TMDB & XSS', () => {
  test('T2-E1: Review star bounds (0, 6, -1, 3.5) & 200/201-char comment boundary enforced strictly', async ({
    api,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;
    const { code } = await setupRoomWithHost(api, { nickname: 'HostRevBounds' });
    const guest = await joinAsGuest(api, code, 'GuestRevBounds');

    const invalidPayloads = [
      { stars: 0, comment: 'zero' },
      { stars: 6, comment: 'six' },
      { stars: -1, comment: 'negative' },
      { stars: 3.5, comment: 'float' },
      { stars: 4, comment: 'a'.repeat(201) },
    ];

    for (const payload of invalidPayloads) {
      const res = await guest.api.upsertReview(code, m0.id, payload);
      expect(res.status, `Expected 400 for review ${JSON.stringify(payload).slice(0, 80)}`).toBe(
        400,
      );
      expect(res.error?.code).toBe('VALIDATION_ERROR');
    }

    // Exact valid boundaries (stars: 1 + 200 chars, stars: 5 + empty comment)
    const minValid = await guest.api.upsertReview(code, m0.id, {
      stars: 1,
      comment: 'a'.repeat(200),
      hasSpoilers: false,
    });
    expect(minValid.status).toBe(200);

    const maxValid = await guest.api.upsertReview(code, m0.id, {
      stars: 5,
      comment: '',
      hasSpoilers: false,
    });
    expect(maxValid.status).toBe(200);
  });

  test('T2-E2: Review delete isolation (never deletes another user review) & unknown movie review returns 404', async ({
    api,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;
    const { code } = await setupRoomWithHost(api, { nickname: 'HostIso' });
    const guestA = await joinAsGuest(api, code, 'AuthorA');
    const guestB = await joinAsGuest(api, code, 'NonAuthorB');

    expect(
      (
        await guestA.api.upsertReview(code, m0.id, {
          stars: 5,
          comment: 'Apenas do AuthorA',
        })
      ).status,
    ).toBe(200);

    // Guest B has not written a review -> DELETE must succeed cleanly (200 or 404, never 500)
    const delB = await guestB.api.deleteReview(code, m0.id);
    expect([200, 404]).toContain(delB.status);

    // AuthorA's review MUST remain untouched
    const snap = await guestA.api.getRoom(code);
    expect(snap.status).toBe(200);
    const reviews = getRoomReviewsForMovie(snap.body.room, m0.id);
    expect(reviews.some((r) => r.stars === 5 && r.comment === 'Apenas do AuthorA')).toBe(true);

    // Unknown movie ID returns 404 MOVIE_NOT_FOUND
    const badMovie = await guestA.api.upsertReview(code, 'nonexistent-movie-999', { stars: 4 });
    expect(badMovie.status).toBe(404);
    expect(badMovie.error?.code).toBe('MOVIE_NOT_FOUND');
  });

  test('T2-E3: Deep recursive export & snapshot secret sanitization (zero hostPin, hash, secret, or token leaks)', async ({
    api,
  }) => {
    const distinctivePin = '847291';
    const { code, hostToken, hostApi } = await setupRoomWithHost(api, {
      nickname: 'SecretAuditor',
      hostPin: distinctivePin,
    });
    const guest = await joinAsGuest(api, code, 'GuestAuditor');

    const snapshotRes = await hostApi.getRoom(code);
    expect(snapshotRes.status).toBe(200);
    assertNoSecretLeak(
      snapshotRes.body,
      [distinctivePin, hostToken, guest.token],
      'GET /api/rooms/:code snapshot',
    );

    const exportRes = await guest.api.exportRoom(code);
    expect(exportRes.status).toBe(200);
    assertNoSecretLeak(
      exportRes.body,
      [distinctivePin, hostToken, guest.token],
      'GET /api/rooms/:code/export payload',
    );
  });

  test('T2-E4: Stored-XSS neutralization in review comments & custom movie title/description', async ({
    api,
    multiBrowser,
  }) => {
    const { host, guests } = await multiBrowser.createHostAndGuests(1, { stubTmdbImages: true });
    const guestSession = guests[0]!;

    const roomCode = await createRoomViaUi(host.page, {
      nickname: 'HostXssMovie',
      pin: '2026',
    });
    await joinRoomViaUi(guestSession.page, {
      code: roomCode,
      nickname: 'GuestXssMovie',
      viaDeepLink: true,
    });

    const apiActor = await joinAsGuest(api, roomCode, 'XssCreator');
    expect((await apiActor.api.hostAuth(roomCode, '2026')).status).toBe(200);

    const imgXss = '<img src=x onerror=window.__xss=1>';
    const scriptXss = '<script>window.__xss=1</script>';

    const addRes = await apiActor.api.addMovie(roomCode, {
      title: imgXss,
      shortTitle: imgXss,
      year: 2025,
      minutes: 105,
      universe: 'Terra-616',
      description: scriptXss,
    });
    expect(addRes.status).toBe(201);
    const customId = addRes.body.movie.id;

    expect(
      (
        await apiActor.api.upsertReview(roomCode, customId, {
          stars: 4,
          comment: imgXss,
          hasSpoilers: false,
        })
      ).status,
    ).toBe(200);

    // Wait for escaped custom title to render on Host & Guest pages, then open its review modal
    await expect(host.page.getByText(imgXss).first()).toBeVisible({ timeout: 10_000 });
    await expect(guestSession.page.getByText(imgXss).first()).toBeVisible({ timeout: 10_000 });

    await getReviewButton(host.page, customId).click();
    await expect(host.page.getByRole('dialog').first()).toBeVisible();
    await expect(host.page.getByRole('dialog').first().getByText(imgXss).first()).toBeVisible();

    await assertNoXssExecuted(host.page);
    await assertNoXssExecuted(guestSession.page);
    assertNoUncaughtPageErrors(host);
    assertNoUncaughtPageErrors(guestSession);
  });

  test('T2-E5: Malformed backup import returns 400 INVALID_BACKUP with atomic rollback & Host-only guard', async ({
    api,
  }) => {
    const catalog = await fetchDynamicCatalog(api);
    const m0 = catalog.movies[0]!;
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostBackupGuard' });
    const guest = await joinAsGuest(api, code, 'GuestBackupGuard');

    // Seed existing room state that MUST survive malformed imports untouched
    expect((await hostApi.setWatched(code, m0.id, true)).status).toBe(200);

    const validExport = await guest.api.exportRoom(code);
    expect(validExport.status).toBe(200);

    // (a) Non-host Guest rejected with 403 FORBIDDEN_HOST_ONLY
    const guestImport = await guest.api.importRoom(code, validExport.body);
    expect(guestImport.status).toBe(403);
    expect(guestImport.error?.code).toBe('FORBIDDEN_HOST_ONLY');

    // (b) Malformed backups rejected with 400 INVALID_BACKUP (or VALIDATION_ERROR)
    const malformedPayloads: unknown[] = [
      {},
      { version: 999, movies: 'not-an-array' },
      null,
      {
        ...validExport.body,
        reviews: { [m0.id]: [{ authorName: 'Bad', stars: 99, comment: 'invalid' }] },
      },
    ];

    for (const badBackup of malformedPayloads) {
      const res = await hostApi.importRoom(code, badBackup);
      expect(res.status, `Expected 400 for malformed backup`).toBe(400);
      expect(['INVALID_BACKUP', 'VALIDATION_ERROR']).toContain(res.error?.code);
    }

    // (c) Verify atomic rollback left existing watched movie intact
    const snapAfter = await hostApi.getRoom(code);
    expect(snapAfter.status).toBe(200);
    expect(isMovieWatched(snapAfter.body.room.watched, m0.id)).toBe(true);
  });

  test('T2-E6: TMDB search returns 503 TMDB_NOT_CONFIGURED when unconfigured, 401 when unauthenticated, and handles empty query', async ({
    api,
  }) => {
    const { code } = await setupRoomWithHost(api, { nickname: 'HostTmdb' });
    const guest = await joinAsGuest(api, code, 'GuestTmdb');

    // Unauthenticated call -> 401 UNAUTHORIZED
    const unauth = await api.searchTmdb('avengers', { token: null });
    expect(unauth.status).toBe(401);
    expect(unauth.error?.code).toBe('UNAUTHORIZED');

    // Authenticated member without TMDB_API_KEY -> 503 TMDB_NOT_CONFIGURED
    const noKey = await guest.api.searchTmdb('avengers');
    expect(noKey.status).toBe(503);
    expect(noKey.error?.code).toBe('TMDB_NOT_CONFIGURED');

    // Empty query -> 400 VALIDATION_ERROR or 503 TMDB_NOT_CONFIGURED (depending on check order)
    const emptyQ = await guest.api.searchTmdb('');
    expect([400, 503]).toContain(emptyQ.status);
    expect(['VALIDATION_ERROR', 'TMDB_NOT_CONFIGURED']).toContain(emptyQ.error?.code);
  });

  test('T2-E7: Custom movie validation bounds (empty title, <=0 minutes, invalid year, javascript: posterUrl) & 404 delete', async ({
    api,
  }) => {
    const { code, hostApi } = await setupRoomWithHost(api, { nickname: 'HostMovieBounds' });

    const invalidMovies = [
      { title: '', year: 2024, minutes: 120, universe: 'Terra-616' },
      { title: 'Zero Min', year: 2024, minutes: 0, universe: 'Terra-616' },
      { title: 'Negative Min', year: 2024, minutes: -10, universe: 'Terra-616' },
      { title: 'Ancient Year', year: 1800, minutes: 100, universe: 'Terra-616' },
      {
        title: 'XSS Poster',
        year: 2024,
        minutes: 100,
        universe: 'Terra-616',
        posterUrl: 'javascript:alert(1)',
      },
    ];

    for (const payload of invalidMovies) {
      const res = await hostApi.addMovie(code, payload);
      expect(res.status, `Expected 400 for custom movie ${JSON.stringify(payload)}`).toBe(400);
      expect(res.error?.code).toBe('VALIDATION_ERROR');
    }

    const badDelete = await hostApi.deleteMovie(code, 'unknown-custom-999');
    expect(badDelete.status).toBe(404);
    expect(badDelete.error?.code).toBe('MOVIE_NOT_FOUND');
  });
});
