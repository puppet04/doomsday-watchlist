import { DEFAULT_TARGET_DATE, LOKI_EPISODES } from './catalog.js';
import type { LokiMode } from './schemas.js';

export const ROOM_CODE_MIN_LENGTH = 2;
export const ROOM_CODE_MAX_LENGTH = 16;

const MS_PER_SECOND = 1_000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const MS_PER_HOUR = 60 * MS_PER_MINUTE;
const MS_PER_DAY = 24 * MS_PER_HOUR;
const MS_PER_WEEK = 7 * MS_PER_DAY;

export interface RuntimeMovieLike {
  id: string;
  order?: number | string;
  title?: string;
  shortTitle?: string;
  minutes: number;
  shortMinutes?: number;
  isLoki?: boolean;
}

export interface LokiEpisodeLike {
  id: string;
  isKey: boolean;
}

export interface MarathonStats {
  totalCount: number;
  watchedCount: number;
  remainingCount: number;
  totalMinutes: number;
  watchedMinutes: number;
  remainingMinutes: number;
  percent: number;
  totalDuration: string;
  watchedDuration: string;
  remainingDuration: string;
  isComplete: boolean;
  hasLoki: boolean;
  isLokiWatched: boolean;
  lokiMode: LokiMode;
  lokiWatchedEpisodes: number;
  lokiTotalEpisodes: number;
  lokiPartialMinutes: number;
}

export type PacingStatus = 'completed' | 'released' | 'sameDay' | 'onTrack';

export interface MarathonPacing {
  status: PacingStatus;
  remainingMs: number;
  remainingDays: number;
  remainingWeeks: number;
  moviesPerWeek: number;
  hoursPerWeek: number;
  summary: string;
}

export interface CountdownBreakdown {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  totalMs: number;
  isReleased: boolean;
}

export interface VoteEntryLike {
  participantId?: string;
  movieId: string;
  nickname?: string;
  name?: string;
}

export interface RankedVoteItem<TMovie extends RuntimeMovieLike = RuntimeMovieLike> {
  movieId: string;
  movie: TMovie;
  count: number;
  voterIds: string[];
  voters: string[];
}

export interface VoteStats<TMovie extends RuntimeMovieLike = RuntimeMovieLike> {
  ranked: RankedVoteItem<TMovie>[];
  top3: RankedVoteItem<TMovie>[];
  leaders: RankedVoteItem<TMovie>[];
  maxVotes: number;
  isTie: boolean;
  winnerMovieId: string | null;
  totalActiveVotes: number;
  excludedVotes: number;
  votersByMovie: Record<string, string[]>;
  allVoters: string[];
  allVoterIds: string[];
}

export interface AverageRatingResult {
  average: number;
  count: number;
}

export interface PlaybackSessionLike {
  status: string;
  anchorPositionSec: number;
  anchorServerMs: number;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function formatPtDecimal(value: number): string {
  const rounded = round1(value);
  return Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(1).replace('.', ',');
}

function parseTimestamp(
  input: string | number | Date,
  fallbackMs: number
): number {
  if (input instanceof Date) {
    const ms = input.getTime();
    return Number.isFinite(ms) ? ms : fallbackMs;
  }
  if (typeof input === 'number') {
    return Number.isFinite(input) ? input : fallbackMs;
  }
  const ms = Date.parse(input);
  return Number.isFinite(ms) ? ms : fallbackMs;
}

function parseOrder(
  order: number | string | undefined,
  fallbackIndex: number
): number {
  if (typeof order === 'number' && Number.isFinite(order)) {
    return order;
  }
  if (typeof order === 'string') {
    const parsed = Number.parseInt(order.trim(), 10);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return fallbackIndex + 1;
}

export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return '0h 00min';
  }
  const safeMinutes = Math.round(minutes);
  const hours = Math.floor(safeMinutes / 60);
  const mins = safeMinutes % 60;
  return `${hours}h ${String(mins).padStart(2, '0')}min`;
}

export function getMovieMinutes(
  movie: RuntimeMovieLike,
  lokiMode: LokiMode
): number {
  const raw =
    movie.isLoki &&
    lokiMode === 'short' &&
    typeof movie.shortMinutes === 'number' &&
    Number.isFinite(movie.shortMinutes) &&
    movie.shortMinutes > 0
      ? movie.shortMinutes
      : movie.minutes;

  if (!Number.isFinite(raw) || raw <= 0) {
    return 0;
  }
  return Math.round(raw);
}

export function computeMarathonStats(
  movies: readonly RuntimeMovieLike[],
  watched: Record<string, unknown> | null | undefined,
  lokiMode: LokiMode,
  lokiEpisodes: Record<string, boolean> | null | undefined,
  lokiCatalog: readonly LokiEpisodeLike[] = LOKI_EPISODES
): MarathonStats {
  const totalCount = movies.length;
  let watchedCount = 0;
  let totalMinutes = 0;
  let watchedMinutes = 0;
  let lokiMovie: RuntimeMovieLike | undefined;

  for (const movie of movies) {
    const mins = getMovieMinutes(movie, lokiMode);
    totalMinutes += mins;

    if (Boolean(watched && Object.hasOwn(watched, movie.id) && watched[movie.id])) {
      watchedCount += 1;
      watchedMinutes += mins;
    }

    if (movie.isLoki && !lokiMovie) {
      lokiMovie = movie;
    }
  }

  let hasLoki = false;
  let isLokiWatched = false;
  let lokiTotalEpisodes = 0;
  let lokiWatchedEpisodes = 0;
  let lokiPartialMinutes = 0;

  if (lokiMovie) {
    hasLoki = true;
    isLokiWatched = Boolean(
      watched && Object.hasOwn(watched, lokiMovie.id) && watched[lokiMovie.id]
    );
    const relevantEpisodes =
      lokiMode === 'short'
        ? lokiCatalog.filter((episode) => episode.isKey)
        : lokiCatalog;

    lokiTotalEpisodes = relevantEpisodes.length;
    lokiWatchedEpisodes = relevantEpisodes.filter((episode) =>
      Boolean(lokiEpisodes && Object.hasOwn(lokiEpisodes, episode.id) && lokiEpisodes[episode.id])
    ).length;

    if (!isLokiWatched && lokiTotalEpisodes > 0 && lokiWatchedEpisodes > 0) {
      const lokiModeMinutes = getMovieMinutes(lokiMovie, lokiMode);
      lokiPartialMinutes = Math.min(
        lokiModeMinutes,
        Math.round((lokiWatchedEpisodes / lokiTotalEpisodes) * lokiModeMinutes)
      );
      watchedMinutes += lokiPartialMinutes;
    }
  }

  watchedMinutes = Math.min(totalMinutes, watchedMinutes);
  const remainingCount = Math.max(0, totalCount - watchedCount);
  const remainingMinutes = Math.max(0, totalMinutes - watchedMinutes);

  let percent = 0;
  if (totalMinutes > 0) {
    if (remainingMinutes === 0) {
      percent = 100;
    } else {
      percent = Math.min(99, Math.round((watchedMinutes / totalMinutes) * 100));
    }
  }

  return {
    totalCount,
    watchedCount,
    remainingCount,
    totalMinutes,
    watchedMinutes,
    remainingMinutes,
    percent,
    totalDuration: formatDuration(totalMinutes),
    watchedDuration: formatDuration(watchedMinutes),
    remainingDuration: formatDuration(remainingMinutes),
    isComplete: totalCount > 0 && watchedCount === totalCount,
    hasLoki,
    isLokiWatched,
    lokiMode,
    lokiWatchedEpisodes,
    lokiTotalEpisodes,
    lokiPartialMinutes,
  };
}

export function computePacing(
  remainingMovies: number,
  remainingMinutes: number,
  targetDate: string | number | Date = DEFAULT_TARGET_DATE,
  now: string | number | Date = Date.now()
): MarathonPacing {
  const safeMovies = Number.isFinite(remainingMovies)
    ? Math.max(0, Math.floor(remainingMovies))
    : 0;
  const safeMinutes = Number.isFinite(remainingMinutes)
    ? Math.max(0, Math.round(remainingMinutes))
    : 0;

  const defaultTargetMs = Date.parse(DEFAULT_TARGET_DATE);
  const nowMs = parseTimestamp(now, Date.now());
  const targetMs = parseTimestamp(targetDate, defaultTargetMs);
  const diffMs = targetMs - nowMs;

  if (safeMovies <= 0) {
    const clampedMs = Math.max(0, diffMs);
    return {
      status: 'completed',
      remainingMs: clampedMs,
      remainingDays: Math.floor(clampedMs / MS_PER_DAY),
      remainingWeeks: round1(clampedMs / MS_PER_WEEK),
      moviesPerWeek: 0,
      hoursPerWeek: 0,
      summary: 'Maratona concluída! Prontos para Vingadores: Secret Wars!',
    };
  }

  if (diffMs <= 0) {
    return {
      status: 'released',
      remainingMs: 0,
      remainingDays: 0,
      remainingWeeks: 0,
      moviesPerWeek: 0,
      hoursPerWeek: 0,
      summary: 'A estreia já chegou! Hora de maratonar no seu ritmo.',
    };
  }

  const exactWeeks = diffMs / MS_PER_WEEK;
  const remainingWeeks = round1(exactWeeks);
  const effectiveWeeks = Math.max(1, exactWeeks);

  if (diffMs < MS_PER_DAY) {
    const moviesPerWeek = round1(safeMovies / effectiveWeeks);
    const hoursPerWeek = round1(safeMinutes / 60 / effectiveWeeks);
    const summary =
      safeMovies === 1
        ? `É hoje! Falta apenas 1 título (${formatDuration(safeMinutes)}).`
        : `É hoje! Faltam ${safeMovies} títulos (${formatDuration(safeMinutes)}).`;

    return {
      status: 'sameDay',
      remainingMs: diffMs,
      remainingDays: 0,
      remainingWeeks,
      moviesPerWeek,
      hoursPerWeek,
      summary,
    };
  }

  const remainingDays = Math.floor(diffMs / MS_PER_DAY);
  const moviesPerWeek = round1(safeMovies / effectiveWeeks);
  const hoursPerWeek = round1(safeMinutes / 60 / effectiveWeeks);

  const summary =
    remainingDays < 7
      ? `Reta final (${remainingDays} ${remainingDays === 1 ? 'dia' : 'dias'}): ${safeMovies} ${safeMovies === 1 ? 'título' : 'títulos'} (${formatDuration(safeMinutes)})`
      : `Ritmo sugerido: ${formatPtDecimal(moviesPerWeek)} ${moviesPerWeek === 1 ? 'título/semana' : 'títulos/semana'} (${formatPtDecimal(hoursPerWeek)}h/sem)`;

  return {
    status: 'onTrack',
    remainingMs: diffMs,
    remainingDays,
    remainingWeeks,
    moviesPerWeek,
    hoursPerWeek,
    summary,
  };
}

export function computeCountdown(
  targetDate: string | number | Date = DEFAULT_TARGET_DATE,
  now: string | number | Date = Date.now()
): CountdownBreakdown {
  const defaultTargetMs = Date.parse(DEFAULT_TARGET_DATE);
  const nowMs = parseTimestamp(now, Date.now());
  const targetMs = parseTimestamp(targetDate, defaultTargetMs);
  const diffMs = targetMs - nowMs;

  if (diffMs <= 0) {
    return {
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      totalMs: 0,
      isReleased: true,
    };
  }

  return {
    days: Math.floor(diffMs / MS_PER_DAY),
    hours: Math.floor((diffMs / MS_PER_HOUR) % 24),
    minutes: Math.floor((diffMs / MS_PER_MINUTE) % 60),
    seconds: Math.floor((diffMs / MS_PER_SECOND) % 60),
    totalMs: diffMs,
    isReleased: false,
  };
}

export function computeVoteStats<TMovie extends RuntimeMovieLike>(
  movies: readonly TMovie[],
  watched: Record<string, unknown> | null | undefined,
  votes:
    | Record<string, VoteEntryLike>
    | readonly VoteEntryLike[]
    | null
    | undefined
): VoteStats<TMovie> {
  const movieLookup = new Map<string, { movie: TMovie; orderNum: number }>();
  movies.forEach((movie, index) => {
    movieLookup.set(movie.id, {
      movie,
      orderNum: parseOrder(movie.order, index),
    });
  });

  // Deduplicate by participantId (last write wins for arrays)
  const normalizedEntries = new Map<
    string,
    { participantId: string; entry: VoteEntryLike }
  >();

  if (Array.isArray(votes)) {
    votes.forEach((entry, index) => {
      if (!entry) return;
      const rawId = entry.participantId?.trim();
      const key = rawId && rawId.length > 0 ? rawId : `__anon_${index}`;
      normalizedEntries.set(key, { participantId: key, entry });
    });
  } else if (votes && typeof votes === 'object') {
    for (const [key, entry] of Object.entries(votes)) {
      if (!entry) continue;
      const rawId = entry.participantId?.trim();
      const participantId = rawId && rawId.length > 0 ? rawId : key;
      normalizedEntries.set(participantId, { participantId, entry });
    }
  }

  const tallyMap = new Map<
    string,
    { item: RankedVoteItem<TMovie>; orderNum: number }
  >();
  const allVoters: string[] = [];
  const allVoterIds: string[] = [];
  let excludedVotes = 0;

  for (const { participantId, entry } of normalizedEntries.values()) {
    const movieId = typeof entry.movieId === 'string' ? entry.movieId : '';
    const found = movieId ? movieLookup.get(movieId) : undefined;

    if (!found || Boolean(watched && Object.hasOwn(watched, movieId) && watched[movieId])) {
      excludedVotes += 1;
      continue;
    }

    const displayName = (entry.nickname ?? entry.name ?? '').trim() || 'Anônimo';
    let bucket = tallyMap.get(movieId);
    if (!bucket) {
      bucket = {
        orderNum: found.orderNum,
        item: {
          movieId,
          movie: found.movie,
          count: 0,
          voterIds: [],
          voters: [],
        },
      };
      tallyMap.set(movieId, bucket);
    }

    bucket.item.count += 1;
    bucket.item.voterIds.push(participantId);
    bucket.item.voters.push(displayName);
    allVoterIds.push(participantId);
    allVoters.push(displayName);
  }

  const ranked = Array.from(tallyMap.values())
    .sort((a, b) => {
      if (b.item.count !== a.item.count) {
        return b.item.count - a.item.count;
      }
      if (a.orderNum !== b.orderNum) {
        return a.orderNum - b.orderNum;
      }
      return a.item.movieId.localeCompare(b.item.movieId);
    })
    .map((bucket) => bucket.item);

  const top3 = ranked.slice(0, 3);
  const maxVotes = ranked[0]?.count ?? 0;
  const leaders =
    maxVotes > 0 ? ranked.filter((item) => item.count === maxVotes) : [];
  const isTie = leaders.length > 1;
  const winnerMovieId = leaders.length === 1 ? leaders[0].movieId : null;

  const votersByMovie: Record<string, string[]> = {};
  for (const item of ranked) {
    votersByMovie[item.movieId] = [...item.voters];
  }

  return {
    ranked,
    top3,
    leaders,
    maxVotes,
    isTie,
    winnerMovieId,
    totalActiveVotes: allVoterIds.length,
    excludedVotes,
    votersByMovie,
    allVoters,
    allVoterIds,
  };
}

export function sanitizeRoomCode(raw: string | null | undefined): string {
  if (typeof raw !== 'string') {
    return '';
  }
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/^-+|-+$/g, '')
    .slice(0, ROOM_CODE_MAX_LENGTH)
    .replace(/-+$/g, '');
}

export function generateRoomCode(rng: () => number = Math.random): string {
  const raw = rng();
  const clamped = Number.isFinite(raw)
    ? Math.min(0.999999999, Math.max(0, raw))
    : 0;
  const num = Math.floor(100 + clamped * 900);
  return `DOOM-${num}`;
}

export function clampStars(stars: number): 1 | 2 | 3 | 4 | 5 {
  if (!Number.isFinite(stars)) {
    return 1;
  }
  const rounded = Math.round(stars);
  if (rounded <= 1) return 1;
  if (rounded >= 5) return 5;
  return rounded as 1 | 2 | 3 | 4 | 5;
}

export function computeAverageRating(
  reviews:
    | readonly { stars: number }[]
    | Record<string, { stars: number }>
    | null
    | undefined
): AverageRatingResult {
  if (!reviews) {
    return { average: 0, count: 0 };
  }

  const list = Array.isArray(reviews) ? reviews : Object.values(reviews);
  if (list.length === 0) {
    return { average: 0, count: 0 };
  }

  let sum = 0;
  for (const entry of list) {
    sum += clampStars(entry.stars);
  }

  return {
    average: round1(sum / list.length),
    count: list.length,
  };
}

export function computePlaybackPositionSec(
  session: PlaybackSessionLike,
  nowMs: number = Date.now()
): number {
  if (session.status === 'lobby' || session.status === 'counting_down') {
    return 0;
  }

  const safeAnchor = Number.isFinite(session.anchorPositionSec)
    ? Math.max(0, session.anchorPositionSec)
    : 0;

  if (session.status === 'paused') {
    return safeAnchor;
  }

  if (session.status === 'playing') {
    const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
    const safeAnchorMs = Number.isFinite(session.anchorServerMs)
      ? session.anchorServerMs
      : safeNow;
    const elapsedSec = Math.max(0, safeNow - safeAnchorMs) / 1000;
    return safeAnchor + elapsedSec;
  }

  return safeAnchor;
}

export function formatTimestampSec(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return '00:00:00';
  }
  const wholeSeconds = Math.floor(totalSeconds);
  const hours = Math.floor(wholeSeconds / 3600);
  const minutes = Math.floor((wholeSeconds % 3600) / 60);
  const seconds = wholeSeconds % 60;
  return [
    String(hours).padStart(2, '0'),
    String(minutes).padStart(2, '0'),
    String(seconds).padStart(2, '0'),
  ].join(':');
}

export interface MovieWatcher {
  id: string;
  nickname: string;
  avatarColor: string;
}

export interface ParticipantLike {
  id: string;
  nickname: string;
  avatarColor: string;
  isHost?: boolean;
  online?: boolean;
}

export interface WatchedEntryLike {
  byParticipantId: string;
  byName: string;
}

export interface ParticipantWatchStats {
  participantId: string;
  nickname: string;
  avatarColor: string;
  isHost: boolean;
  online: boolean;
  watchedCount: number;
  totalCount: number;
  watchedMinutes: number;
  totalMinutes: number;
  remainingMinutes: number;
  watchedDuration: string;
  remainingDuration: string;
  percent: number;
  watchedMovieIds: string[];
}

export function computeMovieWatchers(
  movieId: string,
  participants: readonly ParticipantLike[],
  watched: Record<string, WatchedEntryLike | undefined> | null | undefined,
  seenBefore: Record<string, string[] | undefined> | null | undefined
): MovieWatcher[] {
  const byId = new Map<string, ParticipantLike>();
  for (const p of participants) {
    byId.set(p.id, p);
  }

  const seenIds = new Set<string>();
  const out: MovieWatcher[] = [];

  const seenList =
    seenBefore && Object.hasOwn(seenBefore, movieId) ? seenBefore[movieId] : undefined;
  if (Array.isArray(seenList)) {
    for (const pid of seenList) {
      if (!pid || seenIds.has(pid)) continue;
      seenIds.add(pid);
      const p = byId.get(pid);
      if (p) {
        out.push({ id: p.id, nickname: p.nickname, avatarColor: p.avatarColor });
      }
    }
  }

  const entry = watched && Object.hasOwn(watched, movieId) ? watched[movieId] : undefined;
  if (entry && entry.byParticipantId && !seenIds.has(entry.byParticipantId)) {
    seenIds.add(entry.byParticipantId);
    const p = byId.get(entry.byParticipantId);
    out.push({
      id: entry.byParticipantId,
      nickname: p?.nickname ?? entry.byName,
      avatarColor: p?.avatarColor ?? '#e11d48',
    });
  } else if (entry && !entry.byParticipantId && entry.byName) {
    const key = `legacy:${entry.byName}`;
    if (!seenIds.has(key)) {
      seenIds.add(key);
      out.push({
        id: key,
        nickname: entry.byName,
        avatarColor: '#e11d48',
      });
    }
  }

  return out;
}

export function computeParticipantWatchStats(
  movies: readonly RuntimeMovieLike[],
  participants: readonly ParticipantLike[],
  watched: Record<string, WatchedEntryLike | undefined> | null | undefined,
  seenBefore: Record<string, string[] | undefined> | null | undefined,
  lokiMode: LokiMode
): ParticipantWatchStats[] {
  const movieMinutesList = movies.map((m) => ({
    id: m.id,
    minutes: getMovieMinutes(m, lokiMode),
  }));
  const totalCount = movieMinutesList.length;
  const totalMinutes = movieMinutesList.reduce((acc, m) => acc + m.minutes, 0);

  const stats = participants.map<ParticipantWatchStats>((p) => {
    let watchedCount = 0;
    let watchedMinutes = 0;
    const watchedMovieIds: string[] = [];

    for (const m of movieMinutesList) {
      const seenList =
        seenBefore && Object.hasOwn(seenBefore, m.id) ? seenBefore[m.id] : undefined;
      const inSeen = Array.isArray(seenList) && seenList.includes(p.id);
      const entry = watched && Object.hasOwn(watched, m.id) ? watched[m.id] : undefined;
      const isMarkedBy = Boolean(entry && entry.byParticipantId === p.id);

      if (inSeen || isMarkedBy) {
        watchedCount += 1;
        watchedMinutes += m.minutes;
        watchedMovieIds.push(m.id);
      }
    }

    const clampedWatched = Math.min(totalMinutes, watchedMinutes);
    const remainingMinutes = Math.max(0, totalMinutes - clampedWatched);
    let percent = 0;
    if (totalMinutes > 0) {
      if (remainingMinutes === 0) {
        percent = 100;
      } else {
        percent = Math.min(99, Math.round((clampedWatched / totalMinutes) * 100));
      }
    }

    return {
      participantId: p.id,
      nickname: p.nickname,
      avatarColor: p.avatarColor,
      isHost: Boolean(p.isHost),
      online: p.online !== false,
      watchedCount,
      totalCount,
      watchedMinutes: clampedWatched,
      totalMinutes,
      remainingMinutes,
      watchedDuration: formatDuration(clampedWatched),
      remainingDuration: formatDuration(remainingMinutes),
      percent,
      watchedMovieIds,
    };
  });

  stats.sort((a, b) => {
    if (b.watchedMinutes !== a.watchedMinutes) return b.watchedMinutes - a.watchedMinutes;
    if (b.watchedCount !== a.watchedCount) return b.watchedCount - a.watchedCount;
    return a.nickname.localeCompare(b.nickname, 'pt-BR');
  });

  return stats;
}

