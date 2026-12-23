import crypto from 'node:crypto';
import {
  AVATAR_COLORS,
  DEFAULT_TARGET_DATE,
  DOOMSDAY_CATALOG,
  LOKI_EPISODES,
  computeAverageRating,
  computeVoteStats,
  generateRoomCode,
  sanitizeRoomCode,
  type ActivityEvent,
  type ActivityEventType,
  type CustomMovieInput,
  type LokiMode,
  type MovieItem,
  type Participant,
  type PodiumMovie,
  type PodiumResponse,
  type Review,
  type RoomBackupPayload,
  type RoomSettings,
  type RoomSnapshot,
  type SpotlightState,
  type UniverseAverage,
  type VoteTallyItem,
  type VotingState,
  type WatchSession,
  type WatchedEntry,
} from '@doomsday/shared';
import { AppError } from '../errors.js';
import {
  generateInviteKey,
  hashHostPin,
  verifyHostPin,
  verifyInviteKey,
} from '../services/authService.js';
import type { DbAdapter, DbExecutor } from './adapter.js';

interface RoomRow {
  code: string;
  title: string;
  host_pin_hash: string;
  version: number;
  lock_progress: number;
  blind_voting: number;
  target_date: string;
  loki_mode: string;
  voting_status: string;
  voting_blind: number;
  voting_winner_movie_id: string | null;
  voting_tied_ids_json: string;
  spotlight_active: number;
  spotlight_movie_id: string | null;
  spotlight_host_id: string | null;
  spotlight_updated_at: number;
  invite_key: string | null;
  created_at: number;
  updated_at: number;
}

interface ParticipantRow {
  id: string;
  room_code: string;
  nickname: string;
  avatar_color: string;
  is_host: number;
  last_seen_at: number;
  created_at: number;
}

interface RoomMovieRow {
  room_code: string;
  id: string;
  order_str: string;
  title: string;
  short_title: string;
  year: string;
  minutes: number;
  short_minutes: number | null;
  is_loki: number;
  is_custom: number;
  universe: string;
  description: string;
  poster_url: string | null;
  tmdb_id: number | null;
  media_type: string | null;
  palette_json: string;
  icon: string;
  sort_index: number;
}

interface WatchedRow {
  room_code: string;
  movie_id: string;
  by_participant_id: string;
  by_name: string;
  at: number;
}

interface LokiEpisodeRow {
  room_code: string;
  episode_id: string;
  watched: number;
}

interface SeenBeforeRow {
  room_code: string;
  movie_id: string;
  participant_id: string;
}

interface VoteRow {
  room_code: string;
  participant_id: string;
  movie_id: string;
  updated_at: number;
}

interface ReviewRow {
  room_code: string;
  movie_id: string;
  participant_id: string;
  participant_name: string;
  stars: number;
  comment: string;
  has_spoilers: number;
  updated_at: number;
}

interface WatchSessionRow {
  room_code: string;
  movie_id: string;
  status: string;
  started_by_participant_id: string;
  started_at: number;
  ready_ids_json: string;
  countdown_seconds: number | null;
  countdown_target_ms: number | null;
  anchor_position_sec: number;
  anchor_server_ms: number;
  paused_by_name: string | null;
  pause_reason: string | null;
  updated_at: number;
}

interface ActivityRow {
  id: string;
  room_code: string;
  type: string;
  actor_name: string;
  summary: string;
  movie_id: string | null;
  created_at: number;
}

function parseJsonArray(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function randomAvatarColor(): string {
  const idx = crypto.randomInt(0, AVATAR_COLORS.length);
  return AVATAR_COLORS[idx] ?? '#00e676';
}

function mapMovieRow(row: RoomMovieRow): MovieItem {
  let palette = { from: '#0f172a', via: '#1e293b', to: '#050706', accent: '#00e676' };
  try {
    const parsed = JSON.parse(row.palette_json);
    if (parsed && typeof parsed === 'object') {
      palette = parsed;
    }
  } catch {
    // keep default
  }
  return {
    id: row.id,
    order: row.order_str,
    title: row.title,
    shortTitle: row.short_title,
    year: row.year,
    minutes: Number(row.minutes),
    ...(row.short_minutes !== null && row.short_minutes !== undefined
      ? { shortMinutes: Number(row.short_minutes) }
      : {}),
    ...(row.is_loki ? { isLoki: true } : {}),
    isCustom: Boolean(row.is_custom),
    universe: row.universe,
    description: row.description,
    posterUrl: row.poster_url ?? null,
    ...(row.tmdb_id !== null && row.tmdb_id !== undefined ? { tmdbId: Number(row.tmdb_id) } : {}),
    ...(row.media_type === 'movie' || row.media_type === 'tv' ? { mediaType: row.media_type } : {}),
    palette,
    icon: row.icon as MovieItem['icon'],
  };
}

function mapParticipantRow(row: ParticipantRow, onlineIds: ReadonlySet<string>): Participant {
  return {
    id: row.id,
    nickname: row.nickname,
    avatarColor: row.avatar_color,
    isHost: Boolean(row.is_host),
    online: onlineIds.has(row.id),
    lastSeenAt: Number(row.last_seen_at),
  };
}

function mapWatchSessionRow(row: WatchSessionRow | undefined): WatchSession | null {
  if (!row) return null;
  const cd = row.countdown_seconds === 3 || row.countdown_seconds === 5 ? row.countdown_seconds : null;
  return {
    movieId: row.movie_id,
    status: row.status as WatchSession['status'],
    startedByParticipantId: row.started_by_participant_id,
    startedAt: Number(row.started_at),
    readyParticipantIds: parseJsonArray(row.ready_ids_json),
    countdownSeconds: cd,
    countdownTargetMs:
      row.countdown_target_ms !== null && row.countdown_target_ms !== undefined
        ? Number(row.countdown_target_ms)
        : null,
    anchorPositionSec: Number(row.anchor_position_sec),
    anchorServerMs: Number(row.anchor_server_ms),
    pausedByName: row.paused_by_name ?? null,
    pauseReason: row.pause_reason ?? null,
    updatedAt: Number(row.updated_at),
  };
}

export class RoomRepository {
  private readonly activityWritesSincePrune = new Map<string, number>();

  constructor(private readonly db: DbAdapter) {}

  async findRoom(executor: DbExecutor, code: string): Promise<RoomRow | undefined> {
    return executor.queryOne<RoomRow>('SELECT * FROM rooms WHERE code = ?', [code]);
  }

  async requireRoom(executor: DbExecutor, code: string): Promise<RoomRow> {
    const room = await this.findRoom(executor, code);
    if (!room) {
      throw new AppError('ROOM_NOT_FOUND');
    }
    return room;
  }

  async findParticipant(
    executor: DbExecutor,
    roomCode: string,
    participantId: string
  ): Promise<ParticipantRow | undefined> {
    return executor.queryOne<ParticipantRow>(
      'SELECT * FROM participants WHERE room_code = ? AND id = ?',
      [roomCode, participantId]
    );
  }

  private async bumpVersion(
    executor: DbExecutor,
    roomCode: string,
    now: number,
    knownPrevVersion?: number
  ): Promise<number> {
    await executor.execute('UPDATE rooms SET version = version + 1, updated_at = ? WHERE code = ?', [
      now,
      roomCode,
    ]);
    if (knownPrevVersion !== undefined) {
      return Number(knownPrevVersion) + 1;
    }
    const row = await executor.queryOne<{ version: number }>(
      'SELECT version FROM rooms WHERE code = ?',
      [roomCode]
    );
    return Number(row?.version ?? 1);
  }

  private async appendActivity(
    executor: DbExecutor,
    roomCode: string,
    type: ActivityEventType,
    actorName: string,
    summary: string,
    movieId: string | null = null,
    now: number = Date.now()
  ): Promise<ActivityEvent> {
    const id = crypto.randomUUID();
    await executor.execute(
      `INSERT INTO activity_events (id, room_code, type, actor_name, summary, movie_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, roomCode, type, actorName, summary.slice(0, 240), movieId, now]
    );
    const writes = (this.activityWritesSincePrune.get(roomCode) ?? 0) + 1;
    if (writes >= 15) {
      this.activityWritesSincePrune.set(roomCode, 0);
      await executor.execute(
        `DELETE FROM activity_events
         WHERE room_code = ? AND id NOT IN (
           SELECT id FROM activity_events WHERE room_code = ? ORDER BY created_at DESC, id DESC LIMIT 50
         )`,
        [roomCode, roomCode]
      );
    } else {
      this.activityWritesSincePrune.set(roomCode, writes);
    }
    return {
      id,
      type,
      actorName,
      summary: summary.slice(0, 240),
      ...(movieId ? { movieId } : { movieId: null }),
      createdAt: now,
    };
  }

  async loadRoomMovies(executor: DbExecutor, roomCode: string): Promise<MovieItem[]> {
    const rows = await executor.queryAll<RoomMovieRow>(
      'SELECT * FROM room_movies WHERE room_code = ? ORDER BY sort_index ASC',
      [roomCode]
    );
    return rows.map(mapMovieRow);
  }

  async loadWatchedMap(executor: DbExecutor, roomCode: string): Promise<Record<string, WatchedEntry>> {
    const rows = await executor.queryAll<WatchedRow>(
      'SELECT * FROM watched_items WHERE room_code = ?',
      [roomCode]
    );
    const out: Record<string, WatchedEntry> = {};
    for (const row of rows) {
      out[row.movie_id] = {
        byParticipantId: row.by_participant_id,
        byName: row.by_name,
        at: Number(row.at),
      };
    }
    return out;
  }

  async loadLokiEpisodes(executor: DbExecutor, roomCode: string): Promise<Record<string, boolean>> {
    const rows = await executor.queryAll<LokiEpisodeRow>(
      'SELECT * FROM loki_episodes WHERE room_code = ?',
      [roomCode]
    );
    const out: Record<string, boolean> = {};
    for (const ep of LOKI_EPISODES) {
      out[ep.id] = false;
    }
    for (const row of rows) {
      out[row.episode_id] = Boolean(row.watched);
    }
    return out;
  }

  async loadSeenBeforeMap(
    executor: DbExecutor,
    roomCode: string
  ): Promise<Record<string, string[]>> {
    const rows = await executor.queryAll<SeenBeforeRow>(
      'SELECT * FROM seen_before WHERE room_code = ?',
      [roomCode]
    );
    const out: Record<string, string[]> = {};
    for (const row of rows) {
      const list = Object.hasOwn(out, row.movie_id) ? out[row.movie_id]! : [];
      list.push(row.participant_id);
      out[row.movie_id] = list;
    }
    return out;
  }

  async loadReviewsByMovie(
    executor: DbExecutor,
    roomCode: string,
    movieId?: string
  ): Promise<Record<string, Review[]>> {
    const rows = movieId
      ? await executor.queryAll<ReviewRow>(
          'SELECT * FROM reviews WHERE room_code = ? AND movie_id = ? ORDER BY updated_at DESC',
          [roomCode, movieId]
        )
      : await executor.queryAll<ReviewRow>(
          'SELECT * FROM reviews WHERE room_code = ? ORDER BY updated_at DESC',
          [roomCode]
        );
    const out: Record<string, Review[]> = {};
    for (const row of rows) {
      const list = Object.hasOwn(out, row.movie_id) ? out[row.movie_id]! : [];
      list.push({
        movieId: row.movie_id,
        participantId: row.participant_id,
        participantName: row.participant_name,
        stars: Number(row.stars),
        comment: row.comment,
        hasSpoilers: Boolean(row.has_spoilers),
        updatedAt: Number(row.updated_at),
      });
      out[row.movie_id] = list;
    }
    return out;
  }

  async buildVotingState(
    executor: DbExecutor,
    room: RoomRow,
    movies: readonly MovieItem[],
    watched: Record<string, WatchedEntry>,
    participants: readonly Participant[],
    viewerParticipantId: string | null
  ): Promise<VotingState> {
    const voteRows = await executor.queryAll<VoteRow>(
      'SELECT * FROM votes WHERE room_code = ? ORDER BY updated_at ASC',
      [room.code]
    );

    const participantNames = new Map<string, string>();
    for (const p of participants) {
      participantNames.set(p.id, p.nickname);
    }

    const voteEntries = voteRows.map((row) => ({
      participantId: row.participant_id,
      movieId: row.movie_id,
      nickname: participantNames.get(row.participant_id) ?? 'Membro',
    }));

    const stats = computeVoteStats(movies, watched, voteEntries);
    const status = room.voting_status as VotingState['status'];
    const blind = Boolean(room.voting_blind);

    // Filter viewer's active vote (auto-excluded if watched/missing)
    const viewerRawVote = viewerParticipantId
      ? voteRows.find((v) => v.participant_id === viewerParticipantId)?.movie_id ?? null
      : null;
    const myVotedMovieId =
      viewerRawVote &&
      !(Object.hasOwn(watched, viewerRawVote) && watched[viewerRawVote]) &&
      movies.some((m) => m.id === viewerRawVote)
        ? viewerRawVote
        : null;

    if (status === 'open' && blind) {
      // Strictly omit tallies, winnerMovieId, tiedMovieIds so no other participant's choice can ever leak
      return {
        status,
        blind: true,
        totalVotes: stats.totalActiveVotes,
        votedParticipantIds: stats.allVoterIds,
        votedParticipantNames: stats.allVoters,
        myVotedMovieId,
        winnerMovieId: null,
        tiedMovieIds: [],
      };
    }

    const tallies: VoteTallyItem[] = stats.ranked.map((item) => ({
      movieId: item.movieId,
      count: item.count,
      voterIds: item.voterIds,
      voterNames: item.voters,
    }));

    return {
      status,
      blind,
      totalVotes: stats.totalActiveVotes,
      votedParticipantIds: stats.allVoterIds,
      votedParticipantNames: stats.allVoters,
      myVotedMovieId,
      winnerMovieId: status === 'revealed' ? room.voting_winner_movie_id ?? null : null,
      tiedMovieIds: status === 'revealed' ? parseJsonArray(room.voting_tied_ids_json) : [],
      tallies,
    };
  }

  async buildRoomSnapshot(
    executor: DbExecutor,
    roomCode: string,
    viewerParticipantId: string | null,
    onlineIds: ReadonlySet<string>,
    parallel = false
  ): Promise<RoomSnapshot> {
    const room = await this.requireRoom(executor, roomCode);
    let movies: MovieItem[];
    let watched: Record<string, WatchedEntry>;
    let lokiEpisodes: Record<string, boolean>;
    let seenBefore: Record<string, string[]>;
    let participantRows: ParticipantRow[];
    let watchSessionRow: WatchSessionRow | undefined;
    let reviews: Record<string, Review[]>;
    let activityRows: ActivityRow[];

    if (parallel) {
      [
        movies,
        watched,
        lokiEpisodes,
        seenBefore,
        participantRows,
        watchSessionRow,
        reviews,
        activityRows,
      ] = await Promise.all([
        this.loadRoomMovies(executor, roomCode),
        this.loadWatchedMap(executor, roomCode),
        this.loadLokiEpisodes(executor, roomCode),
        this.loadSeenBeforeMap(executor, roomCode),
        executor.queryAll<ParticipantRow>(
          'SELECT * FROM participants WHERE room_code = ? ORDER BY created_at ASC',
          [roomCode]
        ),
        executor.queryOne<WatchSessionRow>(
          'SELECT * FROM watch_sessions WHERE room_code = ?',
          [roomCode]
        ),
        this.loadReviewsByMovie(executor, roomCode),
        executor.queryAll<ActivityRow>(
          'SELECT * FROM activity_events WHERE room_code = ? ORDER BY created_at DESC, id DESC LIMIT 50',
          [roomCode]
        ),
      ]);
    } else {
      movies = await this.loadRoomMovies(executor, roomCode);
      watched = await this.loadWatchedMap(executor, roomCode);
      lokiEpisodes = await this.loadLokiEpisodes(executor, roomCode);
      seenBefore = await this.loadSeenBeforeMap(executor, roomCode);
      participantRows = await executor.queryAll<ParticipantRow>(
        'SELECT * FROM participants WHERE room_code = ? ORDER BY created_at ASC',
        [roomCode]
      );
      watchSessionRow = await executor.queryOne<WatchSessionRow>(
        'SELECT * FROM watch_sessions WHERE room_code = ?',
        [roomCode]
      );
      reviews = await this.loadReviewsByMovie(executor, roomCode);
      activityRows = await executor.queryAll<ActivityRow>(
        'SELECT * FROM activity_events WHERE room_code = ? ORDER BY created_at DESC, id DESC LIMIT 50',
        [roomCode]
      );
    }

    const participants = participantRows.map((row) => mapParticipantRow(row, onlineIds));
    const voting = await this.buildVotingState(
      executor,
      room,
      movies,
      watched,
      participants,
      viewerParticipantId
    );

    return {
      code: room.code,
      version: Number(room.version),
      createdAt: Number(room.created_at),
      updatedAt: Number(room.updated_at),
      settings: {
        title: room.title,
        lockProgress: Boolean(room.lock_progress),
        blindVoting: Boolean(room.blind_voting),
        targetDate: room.target_date,
      },
      lokiMode: (room.loki_mode === 'short' ? 'short' : 'full') as LokiMode,
      lokiEpisodes,
      movies,
      watched,
      seenBefore,
      voting,
      watchSession: mapWatchSessionRow(watchSessionRow),
      spotlight: {
        active: Boolean(room.spotlight_active),
        movieId: room.spotlight_movie_id ?? null,
        hostParticipantId: room.spotlight_host_id ?? null,
        updatedAt: Number(room.spotlight_updated_at),
      },
      reviews,
      participants,
      activity: activityRows.map((row) => ({
        id: row.id,
        type: row.type as ActivityEventType,
        actorName: row.actor_name,
        summary: row.summary,
        movieId: row.movie_id ?? null,
        createdAt: Number(row.created_at),
      })),
    };
  }

  async getSnapshot(
    roomCode: string,
    viewerParticipantId: string | null,
    onlineIds: ReadonlySet<string>
  ): Promise<RoomSnapshot> {
    return this.buildRoomSnapshot(this.db, roomCode, viewerParticipantId, onlineIds, true);
  }

  async createRoom(
    input: {
      code?: string;
      nickname: string;
      avatarColor?: string;
      hostPin: string;
      targetDate?: string;
      requireInviteKey?: boolean;
    },
    onlineIds: ReadonlySet<string>
  ): Promise<{ room: RoomSnapshot; participant: Participant; inviteKey: string | null }> {
    const now = Date.now();
    const pinHash = hashHostPin(input.hostPin);
    const avatarColor = input.avatarColor ?? randomAvatarColor();
    const targetDate = input.targetDate ?? DEFAULT_TARGET_DATE;
    const roomTitle = 'Maratona Vingadores: Secret Wars';
    const inviteKey = input.requireInviteKey ? generateInviteKey() : null;

    return this.db.transaction(async (tx) => {
      let roomCode = input.code ? sanitizeRoomCode(input.code) : '';
      if (roomCode) {
        const existing = await this.findRoom(tx, roomCode);
        if (existing) {
          throw new AppError('ROOM_ALREADY_EXISTS');
        }
      } else {
        for (let i = 0; i < 15; i++) {
          const candidate = generateRoomCode();
          const existing = await this.findRoom(tx, candidate);
          if (!existing) {
            roomCode = candidate;
            break;
          }
        }
        if (!roomCode) {
          roomCode = `SW-${crypto.randomInt(1000, 9999)}`;
        }
      }

      await tx.execute(
        `INSERT INTO rooms (
          code, title, host_pin_hash, version, lock_progress, blind_voting, target_date,
          loki_mode, voting_status, voting_blind, voting_winner_movie_id, voting_tied_ids_json,
          spotlight_active, spotlight_movie_id, spotlight_host_id, spotlight_updated_at,
          invite_key, created_at, updated_at
        ) VALUES (?, ?, ?, 1, 0, 0, ?, 'full', 'closed', 0, NULL, '[]', 0, NULL, NULL, 0, ?, ?, ?)`,
        [roomCode, roomTitle, pinHash, targetDate, inviteKey, now, now]
      );

      const participantId = crypto.randomUUID();
      await tx.execute(
        `INSERT INTO participants (id, room_code, nickname, avatar_color, is_host, last_seen_at, created_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`,
        [participantId, roomCode, input.nickname, avatarColor, now, now]
      );

      if (DOOMSDAY_CATALOG.length > 0) {
        const moviePlaceholders = DOOMSDAY_CATALOG.map(
          () => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        ).join(', ');
        const movieParams = DOOMSDAY_CATALOG.flatMap((m, i) => [
          roomCode,
          m.id,
          m.order,
          m.title,
          m.shortTitle,
          m.year,
          m.minutes,
          m.shortMinutes ?? null,
          m.isLoki ? 1 : 0,
          0,
          m.universe,
          m.description,
          m.posterUrl,
          m.tmdbId ?? null,
          m.mediaType ?? null,
          JSON.stringify(m.palette),
          m.icon,
          i,
        ]);
        await tx.execute(
          `INSERT INTO room_movies (
            room_code, id, order_str, title, short_title, year, minutes, short_minutes,
            is_loki, is_custom, universe, description, poster_url, tmdb_id, media_type,
            palette_json, icon, sort_index
          ) VALUES ${moviePlaceholders}`,
          movieParams
        );
      }

      if (LOKI_EPISODES.length > 0) {
        const epPlaceholders = LOKI_EPISODES.map(() => '(?, ?, 0)').join(', ');
        const epParams = LOKI_EPISODES.flatMap((ep) => [roomCode, ep.id]);
        await tx.execute(
          `INSERT INTO loki_episodes (room_code, episode_id, watched) VALUES ${epPlaceholders}`,
          epParams
        );
      }

      const activityId = crypto.randomUUID();
      const activitySummary = `${input.nickname} criou a sala ${roomCode} como Host.`.slice(0, 240);
      await tx.execute(
        `INSERT INTO activity_events (id, room_code, type, actor_name, summary, movie_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [activityId, roomCode, 'room_created', input.nickname, activitySummary, null, now]
      );

      const lokiEpisodes: Record<string, boolean> = {};
      for (const ep of LOKI_EPISODES) {
        lokiEpisodes[ep.id] = false;
      }

      const movies: MovieItem[] = DOOMSDAY_CATALOG.map((m) => ({
        id: m.id,
        order: m.order,
        title: m.title,
        shortTitle: m.shortTitle,
        year: m.year,
        minutes: m.minutes,
        ...(m.shortMinutes !== undefined ? { shortMinutes: m.shortMinutes } : {}),
        ...(m.isLoki ? { isLoki: true } : {}),
        isCustom: false,
        universe: m.universe,
        description: m.description,
        posterUrl: m.posterUrl ?? null,
        ...(m.tmdbId !== undefined ? { tmdbId: m.tmdbId } : {}),
        ...(m.mediaType !== undefined ? { mediaType: m.mediaType } : {}),
        palette: m.palette,
        icon: m.icon,
      }));

      const participant: Participant = {
        id: participantId,
        nickname: input.nickname,
        avatarColor,
        isHost: true,
        online: onlineIds.has(participantId) || true,
        lastSeenAt: now,
      };

      const room: RoomSnapshot = {
        code: roomCode,
        version: 1,
        createdAt: now,
        updatedAt: now,
        settings: {
          title: roomTitle,
          lockProgress: false,
          blindVoting: false,
          targetDate,
        },
        lokiMode: 'full',
        lokiEpisodes,
        movies,
        watched: {},
        seenBefore: {},
        voting: {
          status: 'closed',
          blind: false,
          totalVotes: 0,
          votedParticipantIds: [],
          votedParticipantNames: [],
          myVotedMovieId: null,
          winnerMovieId: null,
          tiedMovieIds: [],
          tallies: [],
        },
        watchSession: null,
        spotlight: {
          active: false,
          movieId: null,
          hostParticipantId: null,
          updatedAt: 0,
        },
        reviews: {},
        participants: [participant],
        activity: [
          {
            id: activityId,
            type: 'room_created',
            actorName: input.nickname,
            summary: activitySummary,
            movieId: null,
            createdAt: now,
          },
        ],
      };

      return { room, participant, inviteKey };
    });
  }

  async getInviteKey(roomCode: string): Promise<string | null> {
    const room = await this.requireRoom(this.db, roomCode);
    return room.invite_key ?? null;
  }

  async rotateInviteKey(roomCode: string): Promise<string> {
    const nextKey = generateInviteKey();
    const now = Date.now();
    await this.db.transaction(async (tx) => {
      await this.requireRoom(tx, roomCode);
      await tx.execute('UPDATE rooms SET invite_key = ?, updated_at = ? WHERE code = ?', [
        nextKey,
        now,
        roomCode,
      ]);
    });
    return nextKey;
  }

  async roomExists(
    code: string,
    onlineCount: number,
    inviteKey?: string
  ): Promise<{ exists: boolean; title?: string; onlineCount?: number }> {
    const room = await this.findRoom(this.db, code);
    if (!room) {
      return { exists: false };
    }
    if (room.invite_key && !verifyInviteKey(inviteKey, room.invite_key)) {
      return { exists: false };
    }
    return {
      exists: true,
      title: room.title,
      onlineCount,
    };
  }

  async joinRoom(
    code: string,
    input: {
      nickname: string;
      avatarColor?: string;
      resumeParticipantId?: string;
      cookieParticipantId?: string;
      inviteKey?: string;
      hostPin?: string;
      onPinFailure?: () => void;
      onPinSuccess?: () => void;
      onInvalidInvite?: () => void;
    },
    onlineIds: ReadonlySet<string>
  ): Promise<{ room: RoomSnapshot; participant: Participant; joinedNew: boolean }> {
    const now = Date.now();
    const { participantId, joinedNew } = await this.db.transaction(async (tx) => {
      const roomRow = await this.requireRoom(tx, code);

      let authenticatedAsHost = false;
      if (input.hostPin) {
        const pinValid = verifyHostPin(input.hostPin, roomRow.host_pin_hash);
        if (!pinValid) {
          input.onPinFailure?.();
          throw new AppError('INVALID_PIN');
        }
        input.onPinSuccess?.();
        authenticatedAsHost = true;
      }

      const candidateResumeId = input.resumeParticipantId ?? input.cookieParticipantId;
      const existing = candidateResumeId
        ? await this.findParticipant(tx, code, candidateResumeId)
        : undefined;

      if (roomRow.invite_key && !existing && !authenticatedAsHost) {
        if (!verifyInviteKey(input.inviteKey, roomRow.invite_key)) {
          input.onInvalidInvite?.();
          throw new AppError('INVALID_INVITE');
        }
      }

      let pid = '';
      let isNew = true;

      if (existing) {
        pid = existing.id;
        isNew = false;
        const nextIsHost = authenticatedAsHost ? 1 : existing.is_host;
        await tx.execute(
          `UPDATE participants SET nickname = ?, avatar_color = ?, is_host = ?, last_seen_at = ?
           WHERE room_code = ? AND id = ?`,
          [
            input.nickname || existing.nickname,
            input.avatarColor ?? existing.avatar_color,
            nextIsHost,
            now,
            code,
            pid,
          ]
        );
      }

      if (!pid) {
        pid = crypto.randomUUID();
        const avatarColor = input.avatarColor ?? randomAvatarColor();
        await tx.execute(
          `INSERT INTO participants (id, room_code, nickname, avatar_color, is_host, last_seen_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [pid, code, input.nickname, avatarColor, authenticatedAsHost ? 1 : 0, now, now]
        );
        await this.appendActivity(
          tx,
          code,
          'participant_joined',
          input.nickname,
          authenticatedAsHost
            ? `${input.nickname} entrou na sala como Host.`
            : `${input.nickname} entrou na sala.`,
          null,
          now
        );
      }

      return { participantId: pid, joinedNew: isNew };
    });

    const effectiveOnline = new Set(onlineIds);
    effectiveOnline.add(participantId);
    const room = await this.getSnapshot(code, participantId, effectiveOnline);
    const participant = room.participants.find((p) => p.id === participantId)!;
    return { room, participant, joinedNew };
  }

  async getParticipantById(
    roomCode: string,
    participantId: string,
    onlineIds: ReadonlySet<string>
  ): Promise<Participant | null> {
    const row = await this.findParticipant(this.db, roomCode, participantId);
    return row ? mapParticipantRow(row, onlineIds) : null;
  }

  async updateMe(
    roomCode: string,
    participantId: string,
    patch: { nickname?: string; avatarColor?: string },
    onlineIds: ReadonlySet<string>
  ): Promise<Participant> {
    const now = Date.now();
    return this.db.transaction(async (tx) => {
      const existing = await this.findParticipant(tx, roomCode, participantId);
      if (!existing) {
        throw new AppError('UNAUTHORIZED');
      }
      const nextNickname = patch.nickname ?? existing.nickname;
      const nextColor = patch.avatarColor ?? existing.avatar_color;
      await tx.execute(
        'UPDATE participants SET nickname = ?, avatar_color = ?, last_seen_at = ? WHERE room_code = ? AND id = ?',
        [nextNickname, nextColor, now, roomCode, participantId]
      );
      const updated = (await this.findParticipant(tx, roomCode, participantId))!;
      return mapParticipantRow(updated, onlineIds);
    });
  }

  async touchParticipantLastSeen(
    roomCode: string,
    participantId: string,
    now: number = Date.now()
  ): Promise<void> {
    await this.db.execute(
      'UPDATE participants SET last_seen_at = ? WHERE room_code = ? AND id = ?',
      [now, roomCode, participantId]
    );
  }

  async listParticipants(
    roomCode: string,
    onlineIds: ReadonlySet<string>
  ): Promise<Participant[]> {
    const rows = await this.db.queryAll<ParticipantRow>(
      'SELECT * FROM participants WHERE room_code = ? ORDER BY created_at ASC',
      [roomCode]
    );
    return rows.map((row) => mapParticipantRow(row, onlineIds));
  }

  async getHostPinHash(roomCode: string): Promise<string> {
    const room = await this.requireRoom(this.db, roomCode);
    return room.host_pin_hash;
  }

  async setParticipantHost(
    roomCode: string,
    participantId: string,
    isHost: boolean,
    actorName: string
  ): Promise<{ activity?: ActivityEvent }> {
    const now = Date.now();
    return this.db.transaction(async (tx) => {
      await tx.execute(
        'UPDATE participants SET is_host = ?, last_seen_at = ? WHERE room_code = ? AND id = ?',
        [isHost ? 1 : 0, now, roomCode, participantId]
      );
      if (isHost) {
        const activity = await this.appendActivity(
          tx,
          roomCode,
          'host_authenticated',
          actorName,
          `${actorName} ativou o Modo Host.`,
          null,
          now
        );
        return { activity };
      }
      return {};
    });
  }

  async updateSettings(
    roomCode: string,
    actorName: string,
    patch: {
      lockProgress?: boolean;
      blindVoting?: boolean;
      targetDate?: string;
      title?: string;
    }
  ): Promise<{ settings: RoomSettings; version: number; activity: ActivityEvent }> {
    const now = Date.now();
    return this.db.transaction(async (tx) => {
      const room = await this.requireRoom(tx, roomCode);
      const nextTitle = patch.title ?? room.title;
      const nextLock =
        patch.lockProgress !== undefined ? (patch.lockProgress ? 1 : 0) : room.lock_progress;
      const nextBlind =
        patch.blindVoting !== undefined ? (patch.blindVoting ? 1 : 0) : room.blind_voting;
      const nextTargetDate = patch.targetDate ?? room.target_date;

      await tx.execute(
        `UPDATE rooms
         SET title = ?, lock_progress = ?, blind_voting = ?, target_date = ?,
             version = version + 1, updated_at = ?
         WHERE code = ?`,
        [nextTitle, nextLock, nextBlind, nextTargetDate, now, roomCode]
      );

      const nextVersion = Number(room.version) + 1;
      const activity = await this.appendActivity(
        tx,
        roomCode,
        'settings_updated',
        actorName,
        `${actorName} atualizou as configurações da sala.`,
        null,
        now
      );

      return {
        settings: {
          title: nextTitle,
          lockProgress: Boolean(nextLock),
          blindVoting: Boolean(nextBlind),
          targetDate: nextTargetDate,
        },
        version: nextVersion,
        activity,
      };
    });
  }

  async addCustomMovie(
    roomCode: string,
    actorName: string,
    input: CustomMovieInput
  ): Promise<{ movie: MovieItem; movies: MovieItem[]; version: number; activity: ActivityEvent }> {
    const now = Date.now();
    return this.db.transaction(async (tx) => {
      await this.requireRoom(tx, roomCode);
      const existingRows = await tx.queryAll<{ sort_index: number }>(
        'SELECT sort_index FROM room_movies WHERE room_code = ? ORDER BY sort_index DESC LIMIT 1',
        [roomCode]
      );
      const maxSort = existingRows[0] ? Number(existingRows[0].sort_index) : -1;
      const nextSort = maxSort + 1;
      const countRow = await tx.queryOne<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM room_movies WHERE room_code = ?',
        [roomCode]
      );
      const currentCount = Number(countRow?.cnt ?? 0);
      if (currentCount >= 100) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Limite máximo de 100 títulos por sala atingido.'
        );
      }
      const orderNum = currentCount + 1;
      const orderStr = String(orderNum).padStart(2, '0');
      const movieId = `custom-${crypto.randomBytes(4).toString('hex')}`;
      const shortTitle = (input.shortTitle ?? input.title).trim().slice(0, 60).toUpperCase();
      const year = String(input.year);
      const palette = {
        from: '#4c0519',
        via: '#160e11',
        to: '#070506',
        accent: '#e11d48',
      };

      await tx.execute(
        `INSERT INTO room_movies (
          room_code, id, order_str, title, short_title, year, minutes, short_minutes,
          is_loki, is_custom, universe, description, poster_url, tmdb_id, media_type,
          palette_json, icon, sort_index
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0, 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          roomCode,
          movieId,
          orderStr,
          input.title,
          shortTitle,
          year,
          input.minutes,
          input.universe,
          input.description ?? '',
          input.posterUrl ?? null,
          input.tmdbId ?? null,
          input.mediaType ?? null,
          JSON.stringify(palette),
          input.icon ?? 'custom',
          nextSort,
        ]
      );

      const version = await this.bumpVersion(tx, roomCode, now);
      const movies = await this.loadRoomMovies(tx, roomCode);
      const movie = movies.find((m) => m.id === movieId)!;
      const activity = await this.appendActivity(
        tx,
        roomCode,
        'movie_added',
        actorName,
        `${actorName} adicionou "${input.title}" à lista.`,
        movieId,
        now
      );
      return { movie, movies, version, activity };
    });
  }

  async deleteMovie(
    roomCode: string,
    actorName: string,
    movieId: string
  ): Promise<{ removedMovieId: string; movies: MovieItem[]; version: number; activity: ActivityEvent }> {
    const now = Date.now();
    return this.db.transaction(async (tx) => {
      const room = await this.requireRoom(tx, roomCode);
      const existing = await tx.queryOne<RoomMovieRow>(
        'SELECT * FROM room_movies WHERE room_code = ? AND id = ?',
        [roomCode, movieId]
      );
      if (!existing) {
        throw new AppError('MOVIE_NOT_FOUND');
      }

      await tx.execute('DELETE FROM room_movies WHERE room_code = ? AND id = ?', [roomCode, movieId]);
      await tx.execute('DELETE FROM watched_items WHERE room_code = ? AND movie_id = ?', [roomCode, movieId]);
      await tx.execute('DELETE FROM seen_before WHERE room_code = ? AND movie_id = ?', [roomCode, movieId]);
      await tx.execute('DELETE FROM votes WHERE room_code = ? AND movie_id = ?', [roomCode, movieId]);
      await tx.execute('DELETE FROM reviews WHERE room_code = ? AND movie_id = ?', [roomCode, movieId]);

      if (room.spotlight_movie_id === movieId) {
        await tx.execute(
          'UPDATE rooms SET spotlight_active = 0, spotlight_movie_id = NULL WHERE code = ?',
          [roomCode]
        );
      }

      const version = await this.bumpVersion(tx, roomCode, now);
      const movies = await this.loadRoomMovies(tx, roomCode);
      const activity = await this.appendActivity(
        tx,
        roomCode,
        'movie_removed',
        actorName,
        `${actorName} removeu "${existing.title}" da lista.`,
        movieId,
        now
      );

      return { removedMovieId: movieId, movies, version, activity };
    });
  }

  async setWatched(
    roomCode: string,
    participant: Participant,
    movieId: string,
    watchedFlag: boolean
  ): Promise<{
    watched: Record<string, WatchedEntry>;
    lokiMode: LokiMode;
    lokiEpisodes: Record<string, boolean>;
    seenBefore: Record<string, string[]>;
    votingStatus: VotingState['status'];
    version: number;
    activity: ActivityEvent;
  }> {
    const now = Date.now();
    return this.db.transaction(async (tx) => {
      const [room, movie] = await Promise.all([
        this.requireRoom(tx, roomCode),
        tx.queryOne<RoomMovieRow>(
          'SELECT * FROM room_movies WHERE room_code = ? AND id = ?',
          [roomCode, movieId]
        ),
      ]);
      if (Boolean(room.lock_progress) && !participant.isHost) {
        throw new AppError('PROGRESS_LOCKED');
      }
      if (!movie) {
        throw new AppError('MOVIE_NOT_FOUND');
      }

      if (watchedFlag) {
        await tx.execute(
          `INSERT INTO watched_items (room_code, movie_id, by_participant_id, by_name, at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(room_code, movie_id) DO UPDATE SET
             by_participant_id = excluded.by_participant_id,
             by_name = excluded.by_name,
             at = excluded.at`,
          [roomCode, movieId, participant.id, participant.nickname, now]
        );
        await tx.execute(
          `INSERT OR IGNORE INTO seen_before (room_code, movie_id, participant_id) VALUES (?, ?, ?)`,
          [roomCode, movieId, participant.id]
        );
      } else {
        await tx.execute('DELETE FROM watched_items WHERE room_code = ? AND movie_id = ?', [
          roomCode,
          movieId,
        ]);
      }

      const version = await this.bumpVersion(tx, roomCode, now, Number(room.version));
      const [watched, lokiEpisodes, seenBefore, activity] = await Promise.all([
        this.loadWatchedMap(tx, roomCode),
        this.loadLokiEpisodes(tx, roomCode),
        this.loadSeenBeforeMap(tx, roomCode),
        this.appendActivity(
          tx,
          roomCode,
          watchedFlag ? 'movie_watched' : 'movie_unwatched',
          participant.nickname,
          watchedFlag
            ? `${participant.nickname} marcou "${movie.title}" como assistido.`
            : `${participant.nickname} desmarcou "${movie.title}".`,
          movieId,
          now
        ),
      ]);

      return {
        watched,
        lokiMode: (room.loki_mode === 'short' ? 'short' : 'full') as LokiMode,
        lokiEpisodes,
        seenBefore,
        votingStatus: (room.voting_status ?? 'closed') as VotingState['status'],
        version,
        activity,
      };
    });
  }

  async setSeenBefore(
    roomCode: string,
    participant: Participant,
    movieId: string,
    seen: boolean
  ): Promise<{
    watched: Record<string, WatchedEntry>;
    lokiMode: LokiMode;
    lokiEpisodes: Record<string, boolean>;
    seenBefore: Record<string, string[]>;
    version: number;
  }> {
    const now = Date.now();
    return this.db.transaction(async (tx) => {
      const [room, movie] = await Promise.all([
        this.requireRoom(tx, roomCode),
        tx.queryOne<{ id: string }>(
          'SELECT id FROM room_movies WHERE room_code = ? AND id = ?',
          [roomCode, movieId]
        ),
      ]);
      if (!movie) {
        throw new AppError('MOVIE_NOT_FOUND');
      }

      if (seen) {
        await tx.execute(
          `INSERT OR IGNORE INTO seen_before (room_code, movie_id, participant_id) VALUES (?, ?, ?)`,
          [roomCode, movieId, participant.id]
        );
      } else {
        await tx.execute(
          'DELETE FROM seen_before WHERE room_code = ? AND movie_id = ? AND participant_id = ?',
          [roomCode, movieId, participant.id]
        );
      }

      const version = await this.bumpVersion(tx, roomCode, now, Number(room.version));
      const [watched, lokiEpisodes, seenBefore] = await Promise.all([
        this.loadWatchedMap(tx, roomCode),
        this.loadLokiEpisodes(tx, roomCode),
        this.loadSeenBeforeMap(tx, roomCode),
      ]);

      return {
        watched,
        lokiMode: (room.loki_mode === 'short' ? 'short' : 'full') as LokiMode,
        lokiEpisodes,
        seenBefore,
        version,
      };
    });
  }

  async updateLoki(
    roomCode: string,
    participant: Participant,
    input: { mode?: LokiMode; episodeToggle?: { id: string; watched: boolean } }
  ): Promise<{
    watched: Record<string, WatchedEntry>;
    lokiMode: LokiMode;
    lokiEpisodes: Record<string, boolean>;
    seenBefore: Record<string, string[]>;
    version: number;
    activity: ActivityEvent;
  }> {
    const now = Date.now();
    return this.db.transaction(async (tx) => {
      const room = await this.requireRoom(tx, roomCode);
      if (Boolean(room.lock_progress) && !participant.isHost) {
        throw new AppError('PROGRESS_LOCKED');
      }

      let nextMode: LokiMode = room.loki_mode === 'short' ? 'short' : 'full';
      if (input.mode) {
        nextMode = input.mode;
        await tx.execute(
          'UPDATE rooms SET loki_mode = ?, version = version + 1, updated_at = ? WHERE code = ?',
          [nextMode, now, roomCode]
        );
      } else {
        await tx.execute('UPDATE rooms SET version = version + 1, updated_at = ? WHERE code = ?', [
          now,
          roomCode,
        ]);
      }
      const version = Number(room.version) + 1;

      if (input.episodeToggle) {
        await tx.execute(
          `INSERT INTO loki_episodes (room_code, episode_id, watched)
           VALUES (?, ?, ?)
           ON CONFLICT(room_code, episode_id) DO UPDATE SET watched = excluded.watched`,
          [roomCode, input.episodeToggle.id, input.episodeToggle.watched ? 1 : 0]
        );
      }

      const summary = input.episodeToggle
        ? `${participant.nickname} atualizou o episódio ${input.episodeToggle.id} de Loki.`
        : `${participant.nickname} alterou Loki para modo ${nextMode === 'short' ? 'Enxuto (5 eps)' : 'Completo (12 eps)'}.`;

      const [watched, lokiEpisodes, seenBefore, activity] = await Promise.all([
        this.loadWatchedMap(tx, roomCode),
        this.loadLokiEpisodes(tx, roomCode),
        this.loadSeenBeforeMap(tx, roomCode),
        this.appendActivity(
          tx,
          roomCode,
          'loki_updated',
          participant.nickname,
          summary,
          '5',
          now
        ),
      ]);

      return {
        watched,
        lokiMode: nextMode,
        lokiEpisodes,
        seenBefore,
        version,
        activity,
      };
    });
  }

  async openVoting(
    roomCode: string,
    actorName: string,
    opts: { blind?: boolean; resetExistingVotes?: boolean }
  ): Promise<{
    version: number;
    activity: ActivityEvent;
    buildVotingForViewer: (viewerId: string | null) => Promise<VotingState>;
  }> {
    const now = Date.now();
    const result = await this.db.transaction(async (tx) => {
      const room = await this.requireRoom(tx, roomCode);
      const blind = opts.blind !== undefined ? opts.blind : Boolean(room.blind_voting);

      if (opts.resetExistingVotes) {
        await tx.execute('DELETE FROM votes WHERE room_code = ?', [roomCode]);
      }

      await tx.execute(
        `UPDATE rooms
         SET voting_status = 'open',
             voting_blind = ?,
             voting_winner_movie_id = NULL,
             voting_tied_ids_json = '[]',
             version = version + 1,
             updated_at = ?
         WHERE code = ?`,
        [blind ? 1 : 0, now, roomCode]
      );

      const version = Number(room.version) + 1;
      const activity = await this.appendActivity(
        tx,
        roomCode,
        'voting_opened',
        actorName,
        blind
          ? `${actorName} abriu a votação (🎭 Voto Secreto).`
          : `${actorName} abriu a votação ao vivo.`,
        null,
        now
      );
      return { version, activity };
    });

    return {
      ...result,
      buildVotingForViewer: this.createLazyVotingViewerFn(roomCode),
    };
  }

  async createVotingStateBuilder(
    roomCode: string
  ): Promise<(viewerId: string | null) => Promise<VotingState>> {
    const [room, movies, watched, voteRows, participantRows] = await Promise.all([
      this.requireRoom(this.db, roomCode),
      this.loadRoomMovies(this.db, roomCode),
      this.loadWatchedMap(this.db, roomCode),
      this.db.queryAll<VoteRow>(
        'SELECT * FROM votes WHERE room_code = ? ORDER BY updated_at ASC',
        [roomCode]
      ),
      this.db.queryAll<ParticipantRow>(
        'SELECT * FROM participants WHERE room_code = ?',
        [roomCode]
      ),
    ]);

    const participantNames = new Map<string, string>();
    for (const p of participantRows) {
      participantNames.set(p.id, p.nickname);
    }

    const voteEntries = voteRows.map((row) => ({
      participantId: row.participant_id,
      movieId: row.movie_id,
      nickname: participantNames.get(row.participant_id) ?? 'Membro',
    }));

    const stats = computeVoteStats(movies, watched, voteEntries);
    const status = room.voting_status as VotingState['status'];
    const blind = Boolean(room.voting_blind);
    const movieIdSet = new Set(movies.map((m) => m.id));
    const votesByParticipant = new Map<string, string>();
    for (const row of voteRows) {
      votesByParticipant.set(row.participant_id, row.movie_id);
    }

    const tallies: VoteTallyItem[] | undefined =
      status === 'open' && blind
        ? undefined
        : stats.ranked.map((item) => ({
            movieId: item.movieId,
            count: item.count,
            voterIds: item.voterIds,
            voterNames: item.voters,
          }));
    const winnerMovieId =
      status === 'revealed' ? room.voting_winner_movie_id ?? null : null;
    const tiedMovieIds =
      status === 'revealed' ? parseJsonArray(room.voting_tied_ids_json) : [];

    return async (viewerParticipantId: string | null): Promise<VotingState> => {
      const viewerRawVote = viewerParticipantId
        ? votesByParticipant.get(viewerParticipantId) ?? null
        : null;
      const myVotedMovieId =
        viewerRawVote &&
        !(Object.hasOwn(watched, viewerRawVote) && watched[viewerRawVote]) &&
        movieIdSet.has(viewerRawVote)
          ? viewerRawVote
          : null;

      if (status === 'open' && blind) {
        return {
          status,
          blind: true,
          totalVotes: stats.totalActiveVotes,
          votedParticipantIds: stats.allVoterIds,
          votedParticipantNames: stats.allVoters,
          myVotedMovieId,
          winnerMovieId: null,
          tiedMovieIds: [],
        };
      }

      return {
        status,
        blind,
        totalVotes: stats.totalActiveVotes,
        votedParticipantIds: stats.allVoterIds,
        votedParticipantNames: stats.allVoters,
        myVotedMovieId,
        winnerMovieId,
        tiedMovieIds,
        tallies,
      };
    };
  }

  private createLazyVotingViewerFn(
    roomCode: string
  ): (viewerId: string | null) => Promise<VotingState> {
    let builderPromise: Promise<(viewerId: string | null) => Promise<VotingState>> | null = null;
    return async (viewerId: string | null): Promise<VotingState> => {
      if (!builderPromise) {
        builderPromise = this.createVotingStateBuilder(roomCode);
      }
      const build = await builderPromise;
      return build(viewerId);
    };
  }

  async getVotingStateForViewer(roomCode: string, viewerId: string | null): Promise<VotingState> {
    const build = await this.createVotingStateBuilder(roomCode);
    return build(viewerId);
  }

  async castVote(
    roomCode: string,
    participant: Participant,
    movieId: string
  ): Promise<{
    version: number;
    activity: ActivityEvent;
    buildVotingForViewer: (viewerId: string | null) => Promise<VotingState>;
  }> {
    const now = Date.now();
    const res = await this.db.transaction(async (tx) => {
      const [room, movie, watched] = await Promise.all([
        this.requireRoom(tx, roomCode),
        tx.queryOne<RoomMovieRow>(
          'SELECT * FROM room_movies WHERE room_code = ? AND id = ?',
          [roomCode, movieId]
        ),
        tx.queryOne<{ movie_id: string }>(
          'SELECT movie_id FROM watched_items WHERE room_code = ? AND movie_id = ?',
          [roomCode, movieId]
        ),
      ]);
      if (room.voting_status !== 'open') {
        throw new AppError('VOTING_NOT_OPEN');
      }
      if (!movie) {
        throw new AppError('MOVIE_NOT_FOUND');
      }
      if (watched) {
        throw new AppError('MOVIE_ALREADY_WATCHED');
      }

      await tx.execute(
        `INSERT INTO votes (room_code, participant_id, movie_id, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(room_code, participant_id) DO UPDATE SET
           movie_id = excluded.movie_id,
           updated_at = excluded.updated_at`,
        [roomCode, participant.id, movieId, now]
      );

      const version = await this.bumpVersion(tx, roomCode, now, Number(room.version));
      const summary = Boolean(room.voting_blind)
        ? `${participant.nickname} registrou voto secreto.`
        : `${participant.nickname} votou em "${movie.short_title}".`;
      const activity = await this.appendActivity(
        tx,
        roomCode,
        'vote_cast',
        participant.nickname,
        summary,
        Boolean(room.voting_blind) ? null : movieId,
        now
      );
      return { version, activity };
    });

    return {
      ...res,
      buildVotingForViewer: this.createLazyVotingViewerFn(roomCode),
    };
  }

  async removeVote(
    roomCode: string,
    participant: Participant
  ): Promise<{
    version: number;
    buildVotingForViewer: (viewerId: string | null) => Promise<VotingState>;
  }> {
    const now = Date.now();
    const res = await this.db.transaction(async (tx) => {
      const room = await this.requireRoom(tx, roomCode);
      if (room.voting_status !== 'open') {
        throw new AppError('VOTING_NOT_OPEN');
      }
      await tx.execute('DELETE FROM votes WHERE room_code = ? AND participant_id = ?', [
        roomCode,
        participant.id,
      ]);
      const version = await this.bumpVersion(tx, roomCode, now, Number(room.version));
      return { version };
    });

    return {
      ...res,
      buildVotingForViewer: this.createLazyVotingViewerFn(roomCode),
    };
  }

  async revealVoting(
    roomCode: string,
    actorName: string
  ): Promise<{
    version: number;
    activity: ActivityEvent;
    buildVotingForViewer: (viewerId: string | null) => Promise<VotingState>;
  }> {
    const now = Date.now();
    const res = await this.db.transaction(async (tx) => {
      const room = await this.requireRoom(tx, roomCode);
      if (room.voting_status !== 'open') {
        throw new AppError('INVALID_VOTING_TRANSITION');
      }

      const [movies, watched, voteRows, participantRows] = await Promise.all([
        this.loadRoomMovies(tx, roomCode),
        this.loadWatchedMap(tx, roomCode),
        tx.queryAll<VoteRow>('SELECT * FROM votes WHERE room_code = ?', [roomCode]),
        tx.queryAll<ParticipantRow>('SELECT * FROM participants WHERE room_code = ?', [roomCode]),
      ]);
      const names = new Map(participantRows.map((p) => [p.id, p.nickname]));
      const stats = computeVoteStats(
        movies,
        watched,
        voteRows.map((v) => ({
          participantId: v.participant_id,
          movieId: v.movie_id,
          nickname: names.get(v.participant_id) ?? 'Membro',
        }))
      );

      const tiedIds = stats.isTie ? stats.leaders.map((l) => l.movieId) : [];
      const winnerId = stats.winnerMovieId;

      await tx.execute(
        `UPDATE rooms
         SET voting_status = 'revealed',
             voting_winner_movie_id = ?,
             voting_tied_ids_json = ?,
             version = version + 1,
             updated_at = ?
         WHERE code = ?`,
        [winnerId, JSON.stringify(tiedIds), now, roomCode]
      );

      const version = Number(room.version) + 1;
      let summary = `${actorName} encerrou a votação sem votos ativos.`;
      if (stats.isTie) {
        summary = `${actorName} revelou empate entre ${tiedIds.length} títulos!`;
      } else if (winnerId) {
        const winnerTitle = movies.find((m) => m.id === winnerId)?.shortTitle ?? winnerId;
        summary = `${actorName} revelou o vencedor: ${winnerTitle}!`;
      }

      const activity = await this.appendActivity(
        tx,
        roomCode,
        'voting_revealed',
        actorName,
        summary,
        winnerId,
        now
      );

      return { version, activity };
    });

    return {
      ...res,
      buildVotingForViewer: this.createLazyVotingViewerFn(roomCode),
    };
  }

  async tiebreakVoting(
    roomCode: string,
    actorName: string,
    input: { mode: 'random' } | { mode: 'manual'; movieId: string }
  ): Promise<{
    winnerMovieId: string;
    candidates: string[];
    version: number;
    activity: ActivityEvent;
    buildVotingForViewer: (viewerId: string | null) => Promise<VotingState>;
  }> {
    const now = Date.now();
    const res = await this.db.transaction(async (tx) => {
      const room = await this.requireRoom(tx, roomCode);
      const tiedIds = parseJsonArray(room.voting_tied_ids_json);
      if (
        room.voting_status !== 'revealed' ||
        room.voting_winner_movie_id !== null ||
        tiedIds.length < 2
      ) {
        throw new AppError('INVALID_VOTING_TRANSITION');
      }

      let winnerMovieId: string;
      let winnerShortTitle: string | undefined;
      if (input.mode === 'manual') {
        const movieExists = await tx.queryOne<{ id: string; short_title: string }>(
          'SELECT id, short_title FROM room_movies WHERE room_code = ? AND id = ?',
          [roomCode, input.movieId]
        );
        if (!movieExists) {
          throw new AppError('MOVIE_NOT_FOUND');
        }
        if (!tiedIds.includes(input.movieId)) {
          throw new AppError('INVALID_VOTING_TRANSITION');
        }
        winnerMovieId = input.movieId;
        winnerShortTitle = movieExists.short_title;
      } else {
        const idx = crypto.randomInt(0, tiedIds.length);
        winnerMovieId = tiedIds[idx]!;
      }

      await tx.execute(
        `UPDATE rooms
         SET voting_winner_movie_id = ?,
             version = version + 1,
             updated_at = ?
         WHERE code = ?`,
        [winnerMovieId, now, roomCode]
      );

      const version = Number(room.version) + 1;
      if (!winnerShortTitle) {
        const winnerMovie = await tx.queryOne<{ short_title: string }>(
          'SELECT short_title FROM room_movies WHERE room_code = ? AND id = ?',
          [roomCode, winnerMovieId]
        );
        winnerShortTitle = winnerMovie?.short_title;
      }
      const activity = await this.appendActivity(
        tx,
        roomCode,
        'voting_tiebreak',
        actorName,
        `${actorName} resolveu o desempate: ${winnerShortTitle ?? winnerMovieId} venceu!`,
        winnerMovieId,
        now
      );

      return {
        winnerMovieId,
        candidates: tiedIds,
        version,
        activity,
      };
    });

    return {
      ...res,
      buildVotingForViewer: this.createLazyVotingViewerFn(roomCode),
    };
  }

  async resetVoting(
    roomCode: string,
    actorName: string
  ): Promise<{
    version: number;
    activity: ActivityEvent;
    buildVotingForViewer: (viewerId: string | null) => Promise<VotingState>;
  }> {
    const now = Date.now();
    const res = await this.db.transaction(async (tx) => {
      const room = await this.requireRoom(tx, roomCode);
      await Promise.all([
        tx.execute('DELETE FROM votes WHERE room_code = ?', [roomCode]),
        tx.execute(
          `UPDATE rooms
           SET voting_status = 'closed',
               voting_blind = 0,
               voting_winner_movie_id = NULL,
               voting_tied_ids_json = '[]',
               version = version + 1,
               updated_at = ?
           WHERE code = ?`,
          [now, roomCode]
        ),
      ]);
      const version = Number(room.version) + 1;
      const activity = await this.appendActivity(
        tx,
        roomCode,
        'voting_reset',
        actorName,
        `${actorName} zerou a votação.`,
        null,
        now
      );
      return { version, activity };
    });

    return {
      ...res,
      buildVotingForViewer: this.createLazyVotingViewerFn(roomCode),
    };
  }

  async startWatchSession(
    roomCode: string,
    participant: Participant,
    movieId: string
  ): Promise<{ watchSession: WatchSession; version: number; activity: ActivityEvent }> {
    const now = Date.now();
    return this.db.transaction(async (tx) => {
      const [room, movie] = await Promise.all([
        this.requireRoom(tx, roomCode),
        tx.queryOne<RoomMovieRow>(
          'SELECT * FROM room_movies WHERE room_code = ? AND id = ?',
          [roomCode, movieId]
        ),
      ]);
      if (!movie) {
        throw new AppError('MOVIE_NOT_FOUND');
      }

      await tx.execute(
        `INSERT INTO watch_sessions (
          room_code, movie_id, status, started_by_participant_id, started_at,
          ready_ids_json, countdown_seconds, countdown_target_ms,
          anchor_position_sec, anchor_server_ms, paused_by_name, pause_reason, updated_at
        ) VALUES (?, ?, 'lobby', ?, ?, '[]', NULL, NULL, 0, ?, NULL, NULL, ?)
        ON CONFLICT(room_code) DO UPDATE SET
          movie_id = excluded.movie_id,
          status = 'lobby',
          started_by_participant_id = excluded.started_by_participant_id,
          started_at = excluded.started_at,
          ready_ids_json = '[]',
          countdown_seconds = NULL,
          countdown_target_ms = NULL,
          anchor_position_sec = 0,
          anchor_server_ms = excluded.anchor_server_ms,
          paused_by_name = NULL,
          pause_reason = NULL,
          updated_at = excluded.updated_at`,
        [roomCode, movieId, participant.id, now, now, now]
      );

      const [version, activity] = await Promise.all([
        this.bumpVersion(tx, roomCode, now, Number(room.version)),
        this.appendActivity(
          tx,
          roomCode,
          'watch_session_started',
          participant.nickname,
          `${participant.nickname} iniciou a sessão "Assistindo Agora": ${movie.short_title}.`,
          movieId,
          now
        ),
      ]);

      return {
        watchSession: {
          movieId,
          status: 'lobby',
          startedByParticipantId: participant.id,
          startedAt: now,
          readyParticipantIds: [],
          countdownSeconds: null,
          countdownTargetMs: null,
          anchorPositionSec: 0,
          anchorServerMs: now,
          pausedByName: null,
          pauseReason: null,
          updatedAt: now,
        },
        version,
        activity,
      };
    });
  }

  async setWatchReady(
    roomCode: string,
    participantId: string,
    ready: boolean
  ): Promise<{ watchSession: WatchSession; version: number }> {
    const now = Date.now();
    return this.db.transaction(async (tx) => {
      const [room, row] = await Promise.all([
        this.requireRoom(tx, roomCode),
        tx.queryOne<WatchSessionRow>(
          'SELECT * FROM watch_sessions WHERE room_code = ?',
          [roomCode]
        ),
      ]);
      if (!row) {
        throw new AppError('WATCH_SESSION_NOT_ACTIVE');
      }
      const readySet = new Set(parseJsonArray(row.ready_ids_json));
      if (ready) {
        readySet.add(participantId);
      } else {
        readySet.delete(participantId);
      }
      const nextReadyIds = Array.from(readySet);
      await tx.execute(
        'UPDATE watch_sessions SET ready_ids_json = ?, updated_at = ? WHERE room_code = ?',
        [JSON.stringify(nextReadyIds), now, roomCode]
      );
      const version = await this.bumpVersion(tx, roomCode, now, Number(room.version));
      const base = mapWatchSessionRow(row)!;
      return {
        watchSession: {
          ...base,
          readyParticipantIds: nextReadyIds,
          updatedAt: now,
        },
        version,
      };
    });
  }

  async startWatchCountdown(
    roomCode: string,
    actorName: string,
    countdownSeconds: 3 | 5 = 3
  ): Promise<{ watchSession: WatchSession; serverTime: number; version: number; activity: ActivityEvent }> {
    const now = Date.now();
    const targetMs = now + countdownSeconds * 1000;
    return this.db.transaction(async (tx) => {
      const [room, row] = await Promise.all([
        this.requireRoom(tx, roomCode),
        tx.queryOne<WatchSessionRow>(
          'SELECT * FROM watch_sessions WHERE room_code = ?',
          [roomCode]
        ),
      ]);
      if (!row) {
        throw new AppError('WATCH_SESSION_NOT_ACTIVE');
      }
      await tx.execute(
        `UPDATE watch_sessions
         SET status = 'counting_down',
             countdown_seconds = ?,
             countdown_target_ms = ?,
             anchor_position_sec = 0,
             anchor_server_ms = ?,
             paused_by_name = NULL,
             pause_reason = NULL,
             updated_at = ?
         WHERE room_code = ?`,
        [countdownSeconds, targetMs, targetMs, now, roomCode]
      );
      const [version, activity] = await Promise.all([
        this.bumpVersion(tx, roomCode, now, Number(room.version)),
        this.appendActivity(
          tx,
          roomCode,
          'watch_session_countdown',
          actorName,
          `${actorName} iniciou a contagem sincronizada (${countdownSeconds}s PLAY!).`,
          row.movie_id,
          now
        ),
      ]);
      const base = mapWatchSessionRow(row)!;
      return {
        watchSession: {
          ...base,
          status: 'counting_down',
          countdownSeconds,
          countdownTargetMs: targetMs,
          anchorPositionSec: 0,
          anchorServerMs: targetMs,
          pausedByName: null,
          pauseReason: null,
          updatedAt: now,
        },
        serverTime: now,
        version,
        activity,
      };
    });
  }

  async controlWatchPlayback(
    roomCode: string,
    actorName: string,
    input: { action: 'play' | 'pause' | 'seek'; positionSec?: number; reason?: string }
  ): Promise<{ watchSession: WatchSession; serverTime: number; version: number; activity: ActivityEvent }> {
    const now = Date.now();
    return this.db.transaction(async (tx) => {
      const [room, row] = await Promise.all([
        this.requireRoom(tx, roomCode),
        tx.queryOne<WatchSessionRow>(
          'SELECT * FROM watch_sessions WHERE room_code = ?',
          [roomCode]
        ),
      ]);
      if (!row) {
        throw new AppError('WATCH_SESSION_NOT_ACTIVE');
      }

      const currentElapsed =
        row.status === 'playing'
          ? Number(row.anchor_position_sec) + Math.max(0, (now - Number(row.anchor_server_ms)) / 1000)
          : Number(row.anchor_position_sec);

      const nextPos = input.positionSec !== undefined ? Math.max(0, input.positionSec) : currentElapsed;
      let nextStatus = row.status;
      let pausedBy: string | null = row.paused_by_name;
      let pauseReason: string | null = row.pause_reason;
      let summary = '';

      if (input.action === 'play') {
        nextStatus = 'playing';
        pausedBy = null;
        pauseReason = null;
        summary = `${actorName} deu play na sessão.`;
      } else if (input.action === 'pause') {
        nextStatus = 'paused';
        pausedBy = actorName;
        pauseReason = input.reason?.trim() || null;
        summary = pauseReason
          ? `${actorName} pausou a sessão (${pauseReason}).`
          : `${actorName} pausou a sessão.`;
      } else {
        // seek keeps playing/paused status (defaults to playing if still in lobby)
        if (nextStatus === 'lobby' || nextStatus === 'counting_down') {
          nextStatus = 'playing';
        }
        summary = `${actorName} ajustou o tempo compartilhado.`;
      }

      await tx.execute(
        `UPDATE watch_sessions
         SET status = ?,
             countdown_seconds = NULL,
             countdown_target_ms = NULL,
             anchor_position_sec = ?,
             anchor_server_ms = ?,
             paused_by_name = ?,
             pause_reason = ?,
             updated_at = ?
         WHERE room_code = ?`,
        [nextStatus, nextPos, now, pausedBy, pauseReason, now, roomCode]
      );

      const [version, activity] = await Promise.all([
        this.bumpVersion(tx, roomCode, now, Number(room.version)),
        this.appendActivity(
          tx,
          roomCode,
          'watch_session_playback',
          actorName,
          summary,
          row.movie_id,
          now
        ),
      ]);

      const base = mapWatchSessionRow(row)!;
      return {
        watchSession: {
          ...base,
          status: nextStatus as WatchSession['status'],
          countdownSeconds: null,
          countdownTargetMs: null,
          anchorPositionSec: nextPos,
          anchorServerMs: now,
          pausedByName: pausedBy,
          pauseReason,
          updatedAt: now,
        },
        serverTime: now,
        version,
        activity,
      };
    });
  }

  async finishWatchSession(
    roomCode: string,
    participant: Participant,
    opts: { markWatched?: boolean; promptReviews?: boolean }
  ): Promise<{
    movieId: string;
    movieTitle: string;
    markedWatched: boolean;
    promptReviews: boolean;
    watched: Record<string, WatchedEntry>;
    lokiMode: LokiMode;
    lokiEpisodes: Record<string, boolean>;
    seenBefore: Record<string, string[]>;
    version: number;
    activity: ActivityEvent;
  }> {
    const now = Date.now();
    return this.db.transaction(async (tx) => {
      const [room, row] = await Promise.all([
        this.requireRoom(tx, roomCode),
        tx.queryOne<WatchSessionRow>(
          'SELECT * FROM watch_sessions WHERE room_code = ?',
          [roomCode]
        ),
      ]);
      if (!row) {
        throw new AppError('WATCH_SESSION_NOT_ACTIVE');
      }

      const movie = await tx.queryOne<RoomMovieRow>(
        'SELECT * FROM room_movies WHERE room_code = ? AND id = ?',
        [roomCode, row.movie_id]
      );
      const movieTitle = movie?.title ?? row.movie_id;

      await tx.execute('DELETE FROM watch_sessions WHERE room_code = ?', [roomCode]);

      const markedWatched = Boolean(opts.markWatched);
      if (markedWatched && movie) {
        await tx.execute(
          `INSERT INTO watched_items (room_code, movie_id, by_participant_id, by_name, at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(room_code, movie_id) DO UPDATE SET
             by_participant_id = excluded.by_participant_id,
             by_name = excluded.by_name,
             at = excluded.at`,
          [roomCode, row.movie_id, participant.id, participant.nickname, now]
        );
      }

      const version = await this.bumpVersion(tx, roomCode, now, Number(room.version));
      const [watched, lokiEpisodes, seenBefore, activity] = await Promise.all([
        this.loadWatchedMap(tx, roomCode),
        this.loadLokiEpisodes(tx, roomCode),
        this.loadSeenBeforeMap(tx, roomCode),
        this.appendActivity(
          tx,
          roomCode,
          'watch_session_finished',
          participant.nickname,
          `${participant.nickname} finalizou a sessão de "${movieTitle}".`,
          row.movie_id,
          now
        ),
      ]);

      return {
        movieId: row.movie_id,
        movieTitle,
        markedWatched,
        promptReviews: Boolean(opts.promptReviews),
        watched,
        lokiMode: (room.loki_mode === 'short' ? 'short' : 'full') as LokiMode,
        lokiEpisodes,
        seenBefore,
        version,
        activity,
      };
    });
  }

  async hasActiveWatchSession(roomCode: string): Promise<boolean> {
    const row = await this.db.queryOne<{ room_code: string }>(
      'SELECT room_code FROM watch_sessions WHERE room_code = ?',
      [roomCode]
    );
    return Boolean(row);
  }

  async updateSpotlight(
    roomCode: string,
    participantId: string,
    input: { active: boolean; movieId?: string }
  ): Promise<{ spotlight: SpotlightState; version: number }> {
    const now = Date.now();
    return this.db.transaction(async (tx) => {
      const room = await this.requireRoom(tx, roomCode);
      let nextMovieId: string | null = input.movieId ?? null;
      if (nextMovieId) {
        const movie = await tx.queryOne<{ id: string }>(
          'SELECT id FROM room_movies WHERE room_code = ? AND id = ?',
          [roomCode, nextMovieId]
        );
        if (!movie) {
          throw new AppError('MOVIE_NOT_FOUND');
        }
      } else if (input.active) {
        const firstMovie = await tx.queryOne<{ id: string }>(
          'SELECT id FROM room_movies WHERE room_code = ? ORDER BY sort_index ASC LIMIT 1',
          [roomCode]
        );
        nextMovieId = firstMovie?.id ?? null;
      }

      const nextHostId = input.active ? participantId : null;
      await tx.execute(
        `UPDATE rooms
         SET spotlight_active = ?,
             spotlight_movie_id = ?,
             spotlight_host_id = ?,
             spotlight_updated_at = ?,
             version = version + 1,
             updated_at = ?
         WHERE code = ?`,
        [
          input.active ? 1 : 0,
          nextMovieId,
          nextHostId,
          now,
          now,
          roomCode,
        ]
      );

      return {
        spotlight: {
          active: input.active,
          movieId: nextMovieId,
          hostParticipantId: nextHostId,
          updatedAt: now,
        },
        version: Number(room.version) + 1,
      };
    });
  }

  async upsertReview(
    roomCode: string,
    participant: Participant,
    movieId: string,
    input: { stars: number; comment?: string; hasSpoilers?: boolean }
  ): Promise<{
    reviews: Review[];
    averageRating: number | null;
    version: number;
    activity: ActivityEvent;
  }> {
    const now = Date.now();
    return this.db.transaction(async (tx) => {
      await this.requireRoom(tx, roomCode);
      const movie = await tx.queryOne<{ id: string; short_title: string }>(
        'SELECT id, short_title FROM room_movies WHERE room_code = ? AND id = ?',
        [roomCode, movieId]
      );
      if (!movie) {
        throw new AppError('MOVIE_NOT_FOUND');
      }

      const comment = (input.comment ?? '').trim().slice(0, 200);
      await tx.execute(
        `INSERT INTO reviews (
          room_code, movie_id, participant_id, participant_name,
          stars, comment, has_spoilers, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(room_code, movie_id, participant_id) DO UPDATE SET
          participant_name = excluded.participant_name,
          stars = excluded.stars,
          comment = excluded.comment,
          has_spoilers = excluded.has_spoilers,
          updated_at = excluded.updated_at`,
        [
          roomCode,
          movieId,
          participant.id,
          participant.nickname,
          input.stars,
          comment,
          input.hasSpoilers ? 1 : 0,
          now,
        ]
      );

      const version = await this.bumpVersion(tx, roomCode, now);
      const byMovie = await this.loadReviewsByMovie(tx, roomCode, movieId);
      const reviews = byMovie[movieId] ?? [];
      const avg = computeAverageRating(reviews);
      const activity = await this.appendActivity(
        tx,
        roomCode,
        'review_saved',
        participant.nickname,
        `${participant.nickname} avaliou ${movie.short_title} com ${input.stars}★.`,
        movieId,
        now
      );

      return {
        reviews,
        averageRating: avg.count > 0 ? avg.average : null,
        version,
        activity,
      };
    });
  }

  async deleteReview(
    roomCode: string,
    participantId: string,
    movieId: string
  ): Promise<{ reviews: Review[]; averageRating: number | null; version: number }> {
    const now = Date.now();
    return this.db.transaction(async (tx) => {
      await this.requireRoom(tx, roomCode);
      const movie = await tx.queryOne<{ id: string }>(
        'SELECT id FROM room_movies WHERE room_code = ? AND id = ?',
        [roomCode, movieId]
      );
      if (!movie) {
        throw new AppError('MOVIE_NOT_FOUND');
      }

      await tx.execute(
        'DELETE FROM reviews WHERE room_code = ? AND movie_id = ? AND participant_id = ?',
        [roomCode, movieId, participantId]
      );

      const version = await this.bumpVersion(tx, roomCode, now);
      const byMovie = await this.loadReviewsByMovie(tx, roomCode, movieId);
      const reviews = byMovie[movieId] ?? [];
      const avg = computeAverageRating(reviews);

      return {
        reviews,
        averageRating: avg.count > 0 ? avg.average : null,
        version,
      };
    });
  }

  async getPodium(roomCode: string): Promise<PodiumResponse> {
    const [, movies, reviewsByMovie] = await Promise.all([
      this.requireRoom(this.db, roomCode),
      this.loadRoomMovies(this.db, roomCode),
      this.loadReviewsByMovie(this.db, roomCode),
    ]);

    const rankedMovies: PodiumMovie[] = [];
    const universeAcc = new Map<
      string,
      { sumStars: number; reviewCount: number; movieIds: Set<string> }
    >();
    const criticAcc = new Map<
      string,
      { participantId: string; participantName: string; reviewCount: number; sumStars: number }
    >();

    for (const movie of movies) {
      const list = Object.hasOwn(reviewsByMovie, movie.id) ? reviewsByMovie[movie.id]! : [];
      if (list.length === 0) continue;

      const avg = computeAverageRating(list);
      const mean = list.reduce((s, r) => s + r.stars, 0) / list.length;
      const variance =
        list.reduce((s, r) => s + (r.stars - mean) ** 2, 0) / list.length;
      const stdDev = Math.round(Math.sqrt(variance) * 100) / 100;

      rankedMovies.push({
        movieId: movie.id,
        title: movie.title,
        shortTitle: movie.shortTitle,
        universe: movie.universe,
        posterUrl: movie.posterUrl,
        averageRating: avg.average,
        reviewCount: list.length,
        ratingStdDev: stdDev,
      });

      const uEntry = universeAcc.get(movie.universe) ?? {
        sumStars: 0,
        reviewCount: 0,
        movieIds: new Set<string>(),
      };
      uEntry.movieIds.add(movie.id);
      for (const rev of list) {
        uEntry.sumStars += rev.stars;
        uEntry.reviewCount += 1;

        const cEntry = criticAcc.get(rev.participantId) ?? {
          participantId: rev.participantId,
          participantName: rev.participantName,
          reviewCount: 0,
          sumStars: 0,
        };
        cEntry.participantName = rev.participantName;
        cEntry.reviewCount += 1;
        cEntry.sumStars += rev.stars;
        criticAcc.set(rev.participantId, cEntry);
      }
      universeAcc.set(movie.universe, uEntry);
    }

    rankedMovies.sort((a, b) => {
      if (b.averageRating !== a.averageRating) {
        return b.averageRating - a.averageRating;
      }
      if (b.reviewCount !== a.reviewCount) {
        return b.reviewCount - a.reviewCount;
      }
      return a.movieId.localeCompare(b.movieId);
    });

    const universeAverages: UniverseAverage[] = Array.from(universeAcc.entries())
      .map(([universe, acc]) => ({
        universe,
        averageRating: Math.round((acc.sumStars / acc.reviewCount) * 10) / 10,
        reviewCount: acc.reviewCount,
        movieCount: acc.movieIds.size,
      }))
      .sort((a, b) => b.averageRating - a.averageRating);

    const favoriteUniverse = universeAverages[0] ?? null;

    const critics = Array.from(criticAcc.values()).sort((a, b) => {
      if (b.reviewCount !== a.reviewCount) {
        return b.reviewCount - a.reviewCount;
      }
      return a.participantName.localeCompare(b.participantName);
    });
    const topCritic = critics[0]
      ? {
          participantId: critics[0].participantId,
          participantName: critics[0].participantName,
          reviewCount: critics[0].reviewCount,
          averageGiven: Math.round((critics[0].sumStars / critics[0].reviewCount) * 10) / 10,
        }
      : null;

    const multiReviewMovies = rankedMovies.filter((m) => m.reviewCount >= 2);
    const divisivePool = multiReviewMovies.length > 0 ? multiReviewMovies : rankedMovies;
    const mostDivisiveMovie =
      [...divisivePool].sort((a, b) => {
        if (b.ratingStdDev !== a.ratingStdDev) {
          return b.ratingStdDev - a.ratingStdDev;
        }
        return b.reviewCount - a.reviewCount;
      })[0] ?? null;

    return {
      rankedMovies,
      universeAverages,
      awards: {
        favoriteUniverse,
        mostActiveCritic: topCritic,
        mostDivisiveMovie,
      },
    };
  }

  async importBackup(
    roomCode: string,
    participant: Participant,
    backup: RoomBackupPayload,
    onlineIds: ReadonlySet<string>
  ): Promise<{ room: RoomSnapshot; version: number }> {
    const now = Date.now();
    return this.db.transaction(async (tx) => {
      await this.requireRoom(tx, roomCode);

      await tx.execute(
        `UPDATE rooms
         SET title = ?,
             lock_progress = ?,
             blind_voting = ?,
             target_date = ?,
             loki_mode = ?,
             version = version + 1,
             updated_at = ?
         WHERE code = ?`,
        [
          backup.settings.title,
          backup.settings.lockProgress ? 1 : 0,
          backup.settings.blindVoting ? 1 : 0,
          backup.settings.targetDate,
          backup.lokiMode,
          now,
          roomCode,
        ]
      );

      await tx.execute('DELETE FROM room_movies WHERE room_code = ?', [roomCode]);
      await tx.execute('DELETE FROM watched_items WHERE room_code = ?', [roomCode]);
      await tx.execute('DELETE FROM loki_episodes WHERE room_code = ?', [roomCode]);
      await tx.execute('DELETE FROM reviews WHERE room_code = ?', [roomCode]);

      const movieIds = new Set<string>();
      for (let i = 0; i < backup.movies.length; i++) {
        const m = backup.movies[i]!;
        movieIds.add(m.id);
        await tx.execute(
          `INSERT INTO room_movies (
            room_code, id, order_str, title, short_title, year, minutes, short_minutes,
            is_loki, is_custom, universe, description, poster_url, tmdb_id, media_type,
            palette_json, icon, sort_index
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            roomCode,
            m.id,
            m.order,
            m.title,
            m.shortTitle,
            m.year,
            m.minutes,
            m.shortMinutes ?? null,
            m.isLoki ? 1 : 0,
            m.isCustom ? 1 : 0,
            m.universe,
            m.description,
            m.posterUrl ?? null,
            m.tmdbId ?? null,
            m.mediaType ?? null,
            JSON.stringify(m.palette),
            m.icon,
            i,
          ]
        );
      }

      for (const [movieId, entry] of Object.entries(backup.watched)) {
        if (!movieIds.has(movieId)) continue;
        await tx.execute(
          `INSERT INTO watched_items (room_code, movie_id, by_participant_id, by_name, at)
           VALUES (?, ?, ?, ?, ?)`,
          [roomCode, movieId, entry.byParticipantId, entry.byName, entry.at]
        );
      }

      for (const ep of LOKI_EPISODES) {
        const isWatched = Boolean(backup.lokiEpisodes[ep.id]);
        await tx.execute(
          'INSERT INTO loki_episodes (room_code, episode_id, watched) VALUES (?, ?, ?)',
          [roomCode, ep.id, isWatched ? 1 : 0]
        );
      }

      for (const [movieId, list] of Object.entries(backup.reviews)) {
        if (!movieIds.has(movieId)) continue;
        for (let idx = 0; idx < list.length; idx++) {
          const rev = list[idx]!;
          const revParticipantId =
            rev.participantId && rev.participantId.trim().length > 0
              ? rev.participantId
              : `imported-${idx}-${crypto.createHash('sha1').update(rev.participantName).digest('hex').slice(0, 8)}`;
          await tx.execute(
            `INSERT INTO reviews (
              room_code, movie_id, participant_id, participant_name,
              stars, comment, has_spoilers, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(room_code, movie_id, participant_id) DO UPDATE SET
              participant_name = excluded.participant_name,
              stars = excluded.stars,
              comment = excluded.comment,
              has_spoilers = excluded.has_spoilers,
              updated_at = excluded.updated_at`,
            [
              roomCode,
              movieId,
              revParticipantId,
              rev.participantName,
              rev.stars,
              rev.comment,
              rev.hasSpoilers ? 1 : 0,
              rev.updatedAt,
            ]
          );
        }
      }

      await this.appendActivity(
        tx,
        roomCode,
        'backup_imported',
        participant.nickname,
        `${participant.nickname} importou um backup JSON da sala.`,
        null,
        now
      );

      const room = await this.buildRoomSnapshot(tx, roomCode, participant.id, onlineIds);
      return { room, version: room.version };
    });
  }
}
