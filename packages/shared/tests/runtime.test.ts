import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TARGET_DATE,
  DOOMSDAY_CATALOG,
  LOKI_EPISODES,
  LOKI_KEY_EPISODES,
} from '../src/catalog.js';
import {
  clampStars,
  computeAverageRating,
  computeCountdown,
  computeMarathonStats,
  computeMovieWatchers,
  computePacing,
  computeParticipantWatchStats,
  computePlaybackPositionSec,
  computeVoteStats,
  formatDuration,
  formatTimestampSec,
  generateRoomCode,
  getMovieMinutes,
  sanitizeRoomCode,
} from '../src/runtime.js';
import { RoomCodeSchema } from '../src/schemas.js';

describe('formatDuration & getMovieMinutes', () => {
  it('formats durations deterministically and safely handles invalid/fractional inputs', () => {
    expect(formatDuration(2350)).toBe('39h 10min');
    expect(formatDuration(2010)).toBe('33h 30min');
    expect(formatDuration(580)).toBe('9h 40min');
    expect(formatDuration(240)).toBe('4h 00min');
    expect(formatDuration(126)).toBe('2h 06min');
    expect(formatDuration(45)).toBe('0h 45min');
    expect(formatDuration(0)).toBe('0h 00min');
    expect(formatDuration(-10)).toBe('0h 00min');
    expect(formatDuration(Number.NaN)).toBe('0h 00min');
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe('0h 00min');
    expect(formatDuration(Number.NEGATIVE_INFINITY)).toBe('0h 00min');
    // Must round BEFORE modulo so 59.6 never produces "0h 60min"
    expect(formatDuration(59.6)).toBe('1h 00min');
    expect(formatDuration(119.8)).toBe('2h 00min');
  });

  it('resolves Loki vs non-Loki movie minutes across modes and edge cases', () => {
    const loki = DOOMSDAY_CATALOG.find((m) => m.isLoki)!;
    const xmen = DOOMSDAY_CATALOG[0];

    expect(getMovieMinutes(loki, 'full')).toBe(580);
    expect(getMovieMinutes(loki, 'short')).toBe(240);
    expect(getMovieMinutes(xmen, 'full')).toBe(104);
    expect(getMovieMinutes(xmen, 'short')).toBe(104);

    // Fallback when isLoki has no valid shortMinutes
    expect(getMovieMinutes({ id: 'l', minutes: 580, isLoki: true }, 'short')).toBe(580);
    expect(getMovieMinutes({ id: 'bad', minutes: -5 }, 'full')).toBe(0);
    expect(getMovieMinutes({ id: 'nan', minutes: Number.NaN }, 'full')).toBe(0);
  });
});

describe('computeMarathonStats', () => {
  it('computes exact full (2350m / 39h 10min) and short (2010m / 33h 30min) baselines', () => {
    const full = computeMarathonStats(DOOMSDAY_CATALOG, {}, 'full', {});
    expect(full.totalCount).toBe(14);
    expect(full.watchedCount).toBe(0);
    expect(full.remainingCount).toBe(14);
    expect(full.totalMinutes).toBe(2350);
    expect(full.watchedMinutes).toBe(0);
    expect(full.remainingMinutes).toBe(2350);
    expect(full.percent).toBe(0);
    expect(full.totalDuration).toBe('39h 10min');
    expect(full.watchedDuration).toBe('0h 00min');
    expect(full.remainingDuration).toBe('39h 10min');
    expect(full.isComplete).toBe(false);
    expect(full.hasLoki).toBe(true);
    expect(full.isLokiWatched).toBe(false);
    expect(full.lokiTotalEpisodes).toBe(12);
    expect(full.lokiWatchedEpisodes).toBe(0);
    expect(full.lokiPartialMinutes).toBe(0);

    const short = computeMarathonStats(DOOMSDAY_CATALOG, {}, 'short', {});
    expect(short.totalMinutes).toBe(2010);
    expect(short.totalDuration).toBe('33h 30min');
    expect(short.lokiTotalEpisodes).toBe(5);
  });

  it('computes proportional Loki partial minutes for all 0..12 episodes in full mode', () => {
    const expectedPartials = [
      0, 48, 97, 145, 193, 242, 290, 338, 387, 435, 483, 532, 580,
    ];

    const lokiEpisodes: Record<string, boolean> = {};
    for (let k = 0; k <= LOKI_EPISODES.length; k += 1) {
      if (k > 0) {
        lokiEpisodes[LOKI_EPISODES[k - 1].id] = true;
      }
      const stats = computeMarathonStats(
        DOOMSDAY_CATALOG,
        {},
        'full',
        lokiEpisodes
      );
      expect(stats.lokiWatchedEpisodes).toBe(k);
      expect(stats.lokiPartialMinutes).toBe(expectedPartials[k]);
      expect(stats.watchedMinutes).toBe(expectedPartials[k]);
      expect(stats.watchedCount).toBe(0);
      expect(stats.isComplete).toBe(false);
    }
  });

  it('computes proportional Loki partial minutes for 0..5 key episodes in short mode and ignores non-key episodes', () => {
    const expectedShortPartials = [0, 48, 96, 144, 192, 240];
    const lokiEpisodes: Record<string, boolean> = {
      T1E02: true,
      T1E03: true,
      T1E04: true,
      T1E05: true,
      T2E01: true,
      T2E02: true,
      T2E03: true,
    };

    for (let k = 0; k <= LOKI_KEY_EPISODES.length; k += 1) {
      if (k > 0) {
        lokiEpisodes[LOKI_KEY_EPISODES[k - 1].id] = true;
      }
      const stats = computeMarathonStats(
        DOOMSDAY_CATALOG,
        {},
        'short',
        lokiEpisodes
      );
      expect(stats.lokiTotalEpisodes).toBe(5);
      expect(stats.lokiWatchedEpisodes).toBe(k);
      expect(stats.lokiPartialMinutes).toBe(expectedShortPartials[k]);
      expect(stats.watchedMinutes).toBe(expectedShortPartials[k]);
    }
  });

  it('never double-counts Loki minutes when Loki is already marked watched', () => {
    const allWatched: Record<string, boolean> = {};
    for (const movie of DOOMSDAY_CATALOG) {
      allWatched[movie.id] = true;
    }
    const allEpisodes: Record<string, boolean> = {};
    for (const ep of LOKI_EPISODES) {
      allEpisodes[ep.id] = true;
    }

    const fullStats = computeMarathonStats(
      DOOMSDAY_CATALOG,
      allWatched,
      'full',
      allEpisodes
    );
    expect(fullStats.watchedCount).toBe(14);
    expect(fullStats.watchedMinutes).toBe(2350);
    expect(fullStats.remainingMinutes).toBe(0);
    expect(fullStats.percent).toBe(100);
    expect(fullStats.isComplete).toBe(true);
    expect(fullStats.isLokiWatched).toBe(true);
    expect(fullStats.lokiPartialMinutes).toBe(0);

    const shortStats = computeMarathonStats(
      DOOMSDAY_CATALOG,
      allWatched,
      'short',
      allEpisodes
    );
    expect(shortStats.watchedMinutes).toBe(2010);
    expect(shortStats.remainingMinutes).toBe(0);
    expect(shortStats.percent).toBe(100);
    expect(shortStats.lokiPartialMinutes).toBe(0);
  });

  it('ignores orphan watched IDs, caps unfinished progress at 99%, handles custom movies and empty lists', () => {
    const withOrphans = computeMarathonStats(
      DOOMSDAY_CATALOG,
      { '1': { byName: 'Ana' }, 'deleted-999': { byName: 'Ana' } },
      'full',
      {}
    );
    expect(withOrphans.watchedCount).toBe(1);
    expect(withOrphans.watchedMinutes).toBe(104);

    // 99% cap when remainingMinutes > 0 even if raw ratio rounds to 100
    const giantMovies = [
      { id: 'a', minutes: 9999 },
      { id: 'b', minutes: 1 },
    ];
    const almostDone = computeMarathonStats(
      giantMovies,
      { a: true },
      'full',
      {}
    );
    expect(almostDone.remainingMinutes).toBe(1);
    expect(almostDone.percent).toBe(99);
    expect(almostDone.isComplete).toBe(false);

    // Custom movie addition
    const extended = [
      ...DOOMSDAY_CATALOG,
      { id: 'custom-1', minutes: 120 },
    ];
    const extendedStats = computeMarathonStats(extended, {}, 'full', {});
    expect(extendedStats.totalCount).toBe(15);
    expect(extendedStats.totalMinutes).toBe(2470);

    // Empty movie list
    const empty = computeMarathonStats([], { '1': true }, 'full', { T1E01: true });
    expect(empty.totalCount).toBe(0);
    expect(empty.watchedCount).toBe(0);
    expect(empty.totalMinutes).toBe(0);
    expect(empty.percent).toBe(0);
    expect(empty.isComplete).toBe(false);
    expect(empty.hasLoki).toBe(false);
  });
});

describe('computePacing & computeCountdown', () => {
  const target = '2026-12-18T00:00:00-03:00';
  const targetMs = Date.parse(target);

  it('prioritizes completed status even when past release date', () => {
    const before = computePacing(0, 0, target, targetMs - 10 * 86_400_000);
    expect(before.status).toBe('completed');
    expect(before.moviesPerWeek).toBe(0);
    expect(before.hoursPerWeek).toBe(0);
    expect(before.summary).toContain('Maratona concluída');

    const after = computePacing(0, 0, target, targetMs + 5 * 86_400_000);
    expect(after.status).toBe('completed');
    expect(after.remainingMs).toBe(0);
  });

  it('handles released status when now >= target with remaining movies', () => {
    const exact = computePacing(3, 400, target, targetMs);
    expect(exact.status).toBe('released');
    expect(exact.remainingMs).toBe(0);
    expect(exact.remainingDays).toBe(0);
    expect(exact.moviesPerWeek).toBe(0);

    const past = computePacing(3, 400, target, targetMs + 60_000);
    expect(past.status).toBe('released');
    expect(past.summary).toContain('estreia já chegou');
  });

  it('handles sameDay (< 24h) without Infinity or inflated weekly pace', () => {
    const twoHoursLeft = targetMs - 2 * 3_600_000;
    const pacing = computePacing(2, 240, target, twoHoursLeft);
    expect(pacing.status).toBe('sameDay');
    expect(pacing.remainingDays).toBe(0);
    expect(pacing.moviesPerWeek).toBe(2);
    expect(pacing.hoursPerWeek).toBe(4);
    expect(pacing.summary).toBe('É hoje! Faltam 2 títulos (4h 00min).');

    const singular = computePacing(1, 120, target, twoHoursLeft);
    expect(singular.summary).toBe('É hoje! Falta apenas 1 título (2h 00min).');
  });

  it('handles onTrack (< 7 days Reta final vs >= 7 days Ritmo sugerido) and invalid date fallback', () => {
    const threeDaysLeft = targetMs - 3 * 86_400_000;
    const finalStretch = computePacing(2, 250, target, threeDaysLeft);
    expect(finalStretch.status).toBe('onTrack');
    expect(finalStretch.remainingDays).toBe(3);
    expect(finalStretch.moviesPerWeek).toBe(2);
    expect(finalStretch.summary).toBe('Reta final (3 dias): 2 títulos (4h 10min)');

    const oneDayLeft = targetMs - (86_400_000 + 3_600_000);
    const oneDay = computePacing(1, 115, target, oneDayLeft);
    expect(oneDay.summary).toBe('Reta final (1 dia): 1 título (1h 55min)');

    const tenWeeksLeft = targetMs - 70 * 86_400_000;
    const steady = computePacing(13, 2200, target, tenWeeksLeft);
    expect(steady.status).toBe('onTrack');
    expect(steady.remainingDays).toBe(70);
    expect(steady.remainingWeeks).toBe(10);
    expect(steady.moviesPerWeek).toBe(1.3);
    expect(steady.hoursPerWeek).toBe(3.7);
    expect(steady.summary).toBe('Ritmo sugerido: 1,3 títulos/semana (3,7h/sem)');

    // Invalid targetDate falls back to DEFAULT_TARGET_DATE
    const fallback = computePacing(1, 120, 'not-a-date', Date.parse(DEFAULT_TARGET_DATE) - 14 * 86_400_000);
    expect(fallback.status).toBe('onTrack');
    expect(fallback.remainingDays).toBe(14);
  });

  it('computes exact countdown breakdown and released zero-state', () => {
    const offset =
      (5 * 86_400 + 4 * 3_600 + 32 * 60 + 19) * 1_000;
    const cd = computeCountdown(target, targetMs - offset);
    expect(cd).toEqual({
      days: 5,
      hours: 4,
      minutes: 32,
      seconds: 19,
      totalMs: offset,
      isReleased: false,
    });

    const released = computeCountdown(target, targetMs);
    expect(released).toEqual({
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      totalMs: 0,
      isReleased: true,
    });
  });
});

describe('computeVoteStats', () => {
  it('excludes watched and non-existent movies, supports Record & Array inputs, and promotes runner-up', () => {
    const votesRecord = {
      p1: { movieId: '3', nickname: 'Ana' },
      p2: { movieId: '3', nickname: 'Beto' },
      p3: { movieId: '7', nickname: 'Clara' },
      p4: { movieId: '999', nickname: 'Ghost' },
    };

    const openStats = computeVoteStats(DOOMSDAY_CATALOG, {}, votesRecord);
    expect(openStats.totalActiveVotes).toBe(3);
    expect(openStats.excludedVotes).toBe(1);
    expect(openStats.winnerMovieId).toBe('3');
    expect(openStats.isTie).toBe(false);
    expect(openStats.maxVotes).toBe(2);
    expect(openStats.votersByMovie['3']).toEqual(['Ana', 'Beto']);

    // Movie #3 gets watched mid-round -> excluded, promoting #7
    const afterWatched = computeVoteStats(
      DOOMSDAY_CATALOG,
      { '3': { byName: 'Host' } },
      votesRecord
    );
    expect(afterWatched.totalActiveVotes).toBe(1);
    expect(afterWatched.excludedVotes).toBe(3);
    expect(afterWatched.winnerMovieId).toBe('7');
    expect(afterWatched.leaders).toHaveLength(1);

    // Array input with duplicate participantId (last write wins) & missing name fallback
    const arrayStats = computeVoteStats(DOOMSDAY_CATALOG, {}, [
      { participantId: 'p1', movieId: '1', name: 'Old' },
      { participantId: 'p1', movieId: '2', name: '   ' },
    ]);
    expect(arrayStats.totalActiveVotes).toBe(1);
    expect(arrayStats.winnerMovieId).toBe('2');
    expect(arrayStats.allVoters).toEqual(['Anônimo']);
  });

  it('sorts deterministically and preserves ALL leaders in a 4-way tie while top3 caps at 3', () => {
    const fourWayVotes = [
      { participantId: 'u4', movieId: '10', nickname: 'D' },
      { participantId: 'u2', movieId: '2', nickname: 'B' },
      { participantId: 'u3', movieId: '5', nickname: 'C' },
      { participantId: 'u1', movieId: '1', nickname: 'A' },
    ];

    const stats = computeVoteStats(DOOMSDAY_CATALOG, {}, fourWayVotes);
    expect(stats.isTie).toBe(true);
    expect(stats.winnerMovieId).toBeNull();
    expect(stats.maxVotes).toBe(1);
    expect(stats.ranked.map((r) => r.movieId)).toEqual(['1', '2', '5', '10']);
    expect(stats.top3.map((r) => r.movieId)).toEqual(['1', '2', '5']);
    expect(stats.leaders.map((r) => r.movieId)).toEqual(['1', '2', '5', '10']);
  });
});

describe('sanitizeRoomCode, generateRoomCode & companion helpers', () => {
  it('sanitizes room codes consistently with RoomCodeSchema', () => {
    expect(sanitizeRoomCode('  doom-616  ')).toBe('DOOM-616');
    expect(sanitizeRoomCode('--doom-616--')).toBe('DOOM-616');
    expect(sanitizeRoomCode('---')).toBe('');
    expect(sanitizeRoomCode('')).toBe('');
    expect(sanitizeRoomCode(null)).toBe('');
    expect(sanitizeRoomCode(undefined)).toBe('');
    // Trailing dash after 16-char slice stripped
    expect(sanitizeRoomCode('ABCDEFGHIJKLMNO-P')).toBe('ABCDEFGHIJKLMNO');
    // Leading dashes stripped BEFORE 16-char slice
    expect(sanitizeRoomCode('----ABCDEFGHIJKLMNOP')).toBe('ABCDEFGHIJKLMNOP');
    // Diacritic folding for pt-BR inputs
    expect(sanitizeRoomCode('capitão-616')).toBe('CAPITAO-616');
    // Strips XSS payloads cleanly
    expect(sanitizeRoomCode('<script>x</script>')).toBe('SCRIPTXSCRIPT');

    for (const raw of ['  doom-616  ', 'capitão-616', 'ABCDEFGHIJKLMNO-P']) {
      const cleaned = sanitizeRoomCode(raw);
      expect(RoomCodeSchema.safeParse(cleaned).success).toBe(true);
    }
  });

  it('generates DOOM-100..DOOM-999 room codes across boundary RNG values', () => {
    expect(generateRoomCode(() => 0)).toBe('DOOM-100');
    expect(generateRoomCode(() => 0.999999)).toBe('DOOM-999');
    expect(generateRoomCode(() => 1)).toBe('DOOM-999');
    expect(generateRoomCode(() => -0.5)).toBe('DOOM-100');
    expect(generateRoomCode(() => Number.NaN)).toBe('DOOM-100');

    const randomCode = generateRoomCode();
    expect(randomCode).toMatch(/^DOOM-[1-9]\d{2}$/);
    expect(RoomCodeSchema.safeParse(randomCode).success).toBe(true);
  });

  it('clamps stars, computes average ratings, and formats synced playback timestamps', () => {
    expect(clampStars(0)).toBe(1);
    expect(clampStars(-4)).toBe(1);
    expect(clampStars(Number.NaN)).toBe(1);
    expect(clampStars(3.6)).toBe(4);
    expect(clampStars(99)).toBe(5);

    expect(computeAverageRating([])).toEqual({ average: 0, count: 0 });
    expect(computeAverageRating(null)).toEqual({ average: 0, count: 0 });
    expect(
      computeAverageRating([{ stars: 5 }, { stars: 4 }, { stars: 4 }])
    ).toEqual({ average: 4.3, count: 3 });
    expect(
      computeAverageRating({ a: { stars: 10 }, b: { stars: 0 } })
    ).toEqual({ average: 3, count: 2 });

    expect(
      computePlaybackPositionSec(
        { status: 'lobby', anchorPositionSec: 30, anchorServerMs: 1000 },
        5000
      )
    ).toBe(0);
    expect(
      computePlaybackPositionSec(
        { status: 'counting_down', anchorPositionSec: 30, anchorServerMs: 1000 },
        5000
      )
    ).toBe(0);
    expect(
      computePlaybackPositionSec(
        { status: 'paused', anchorPositionSec: 42.5, anchorServerMs: 1000 },
        9000
      )
    ).toBe(42.5);
    expect(
      computePlaybackPositionSec(
        { status: 'playing', anchorPositionSec: 10, anchorServerMs: 1000 },
        6500
      )
    ).toBe(15.5);

    expect(formatTimestampSec(0)).toBe('00:00:00');
    expect(formatTimestampSec(-5)).toBe('00:00:00');
    expect(formatTimestampSec(Number.NaN)).toBe('00:00:00');
    expect(formatTimestampSec(2538)).toBe('00:42:18');
    expect(formatTimestampSec(7325.9)).toBe('02:02:05');
  });
});

describe('computeMovieWatchers & computeParticipantWatchStats', () => {
  it('deduplicates watchers across seenBefore and watched, handling missing participants gracefully', () => {
    const participants = [
      { id: 'p1', nickname: 'checchia', avatarColor: '#e11d48', isHost: true, online: true },
      { id: 'p2', nickname: 'Victor', avatarColor: '#38bdf8', isHost: false, online: true },
      { id: 'p3', nickname: 'Ana', avatarColor: '#a78bfa', isHost: false, online: false },
    ];
    const watched = {
      '1': { byParticipantId: 'p1', byName: 'checchia' },
      '2': { byParticipantId: 'gone', byName: 'Ghost' },
    };
    const seenBefore = {
      '1': ['p1', 'p2', 'unknown'],
      '3': ['p3'],
    };

    expect(computeMovieWatchers('1', participants, watched, seenBefore)).toEqual([
      { id: 'p1', nickname: 'checchia', avatarColor: '#e11d48' },
      { id: 'p2', nickname: 'Victor', avatarColor: '#38bdf8' },
    ]);
    expect(computeMovieWatchers('2', participants, watched, seenBefore)).toEqual([
      { id: 'gone', nickname: 'Ghost', avatarColor: '#e11d48' },
    ]);
    expect(computeMovieWatchers('4', participants, watched, seenBefore)).toEqual([]);
  });

  it('calculates per-person watch hours without double counting and sorts by watchedMinutes desc', () => {
    const movies = [
      { id: 'm1', minutes: 120 },
      { id: 'm2', minutes: 60 },
      { id: 'm3', minutes: 580, shortMinutes: 240, isLoki: true },
    ];
    const participants = [
      { id: 'p1', nickname: 'Victor', avatarColor: '#38bdf8', isHost: false, online: true },
      { id: 'p2', nickname: 'checchia', avatarColor: '#e11d48', isHost: true, online: true },
      { id: 'p3', nickname: 'Ana', avatarColor: '#a78bfa', isHost: false, online: false },
    ];
    const watched = {
      m1: { byParticipantId: 'p1', byName: 'Victor' },
      m3: { byParticipantId: 'p2', byName: 'checchia' },
    };
    const seenBefore = {
      m1: ['p1', 'p2'],
      m2: ['p2'],
    };

    const fullStats = computeParticipantWatchStats(movies, participants, watched, seenBefore, 'full');
    expect(fullStats.map((s) => s.nickname)).toEqual(['checchia', 'Victor', 'Ana']);
    expect(fullStats[0]).toMatchObject({
      nickname: 'checchia',
      watchedCount: 3,
      totalCount: 3,
      watchedMinutes: 760,
      remainingMinutes: 0,
      watchedDuration: '12h 40min',
      remainingDuration: '0h 00min',
      percent: 100,
    });
    expect(fullStats[1]).toMatchObject({
      nickname: 'Victor',
      watchedCount: 1,
      watchedMinutes: 120,
      watchedDuration: '2h 00min',
      remainingDuration: '10h 40min',
      percent: 16,
    });
    expect(fullStats[2]).toMatchObject({
      nickname: 'Ana',
      watchedCount: 0,
      watchedMinutes: 0,
      percent: 0,
    });

    const shortStats = computeParticipantWatchStats(movies, participants, watched, seenBefore, 'short');
    expect(shortStats[0]?.watchedMinutes).toBe(420);
    expect(shortStats[0]?.watchedDuration).toBe('7h 00min');
    expect(shortStats[0]?.percent).toBe(100);
  });
});
