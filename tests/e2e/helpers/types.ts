/**
 * Self-contained opaque-box protocol & domain DTOs for Doomsday Watchlist E2E tests.
 * Derived strictly from PROJECT.md Interface Contracts (zero imports from apps/ or packages/).
 */

export const CANONICAL_ERROR_CODES = [
  'INVALID_PIN',
  'INVALID_INVITE',
  'ROOM_ALREADY_EXISTS',
  'ROOM_NOT_FOUND',
  'UNAUTHORIZED',
  'FORBIDDEN_HOST_ONLY',
  'PROGRESS_LOCKED',
  'VOTING_NOT_OPEN',
  'INVALID_VOTING_TRANSITION',
  'MOVIE_ALREADY_WATCHED',
  'MOVIE_NOT_FOUND',
  'WATCH_SESSION_NOT_ACTIVE',
  'INVALID_BACKUP',
  'TMDB_NOT_CONFIGURED',
  'RATE_LIMITED',
  'VALIDATION_ERROR',
] as const;

export type ErrorCode = (typeof CANONICAL_ERROR_CODES)[number];

export interface ErrorDetail {
  code: ErrorCode | string;
  message: string;
  details?: unknown;
}

export interface ErrorEnvelope {
  error: ErrorDetail;
}

export const ALLOWLISTED_EMOJIS = ['🔥', '🤯', '😂', '😭', '👏', '🍿', '💚'] as const;
export type ReactionEmoji = (typeof ALLOWLISTED_EMOJIS)[number];

export const CURATED_UNIVERSES = [
  'Terra-616',
  'Terra-10005',
  'Terra-828',
  'Multiverso / AVT',
] as const;

export type LokiMode = 'full' | 'short';
export type VotingStatus = 'closed' | 'open' | 'revealed';
export type PlaybackAction = 'play' | 'pause' | 'seek';

export interface HealthResponse {
  status: 'ok';
  serverTime: number;
  dbMode: 'sqlite' | 'turso';
  persistent: boolean;
  ephemeralWarning: boolean;
  tmdbEnabled: boolean;
}

export interface MovieDto {
  id: string;
  title: string;
  shortTitle?: string;
  year: number;
  minutes: number;
  universe: string;
  description?: string;
  posterUrl?: string | null;
  icon?: string;
  isCustom?: boolean;
  order?: number;
  [key: string]: unknown;
}

export interface LokiEpisodeDto {
  id: string;
  title: string;
  season?: number;
  episode?: number;
  number?: number;
  minutes?: number;
  isKey: boolean;
  [key: string]: unknown;
}

export interface CatalogResponse {
  movies: MovieDto[];
  lokiEpisodes: LokiEpisodeDto[];
  defaultTargetDate: string;
}

export interface TmdbSearchResultDto {
  tmdbId: number | string;
  title: string;
  year?: number | string | null;
  posterUrl?: string | null;
  overview?: string;
  mediaType?: string;
}

export interface TmdbSearchResponse {
  results: TmdbSearchResultDto[];
}

export interface ParticipantDto {
  id: string;
  nickname: string;
  avatarColor?: string;
  isHost: boolean;
  online?: boolean;
  lastSeenAt?: number;
  [key: string]: unknown;
}

export interface RoomSettingsDto {
  lockProgress: boolean;
  blindVoting: boolean;
  targetDate: string;
  title?: string;
  [key: string]: unknown;
}

export interface VotingStateDto {
  status: VotingStatus;
  blind: boolean;
  tallies?: Record<string, number>;
  counts?: Record<string, number>;
  votes?: Record<string, string>;
  winnerMovieId?: string | null;
  candidates?: string[];
  tieCandidates?: string[];
  myVote?: string | null;
  totalVotes?: number;
  [key: string]: unknown;
}

export interface WatchSessionDto {
  movieId: string;
  status?: string;
  ready?: Record<string, boolean> | string[];
  readyBy?: Record<string, boolean> | string[];
  readyParticipantIds?: string[];
  countdownSeconds?: number | null;
  countdownStartedAt?: number | null;
  playAt?: number | null;
  playbackState?: string;
  state?: string;
  playing?: boolean;
  positionSec?: number;
  pauseReason?: string | null;
  reason?: string | null;
  updatedAt?: number;
  [key: string]: unknown;
}

export interface SpotlightDto {
  active: boolean;
  movieId?: string | null;
  updatedAt?: number;
  [key: string]: unknown;
}

export interface ReviewDto {
  id?: string;
  movieId?: string;
  participantId?: string;
  authorId?: string;
  authorName?: string;
  nickname?: string;
  stars: number;
  comment?: string;
  hasSpoilers?: boolean;
  updatedAt?: number | string;
  createdAt?: number | string;
  [key: string]: unknown;
}

export interface ActivityEventDto {
  id?: string;
  type?: string;
  message?: string;
  actorId?: string;
  actorName?: string;
  byName?: string;
  at?: number | string;
  createdAt?: number | string;
  [key: string]: unknown;
}

export interface RoomSnapshotDto {
  code: string;
  title?: string;
  version: number;
  settings: RoomSettingsDto;
  movies: MovieDto[];
  participants: ParticipantDto[];
  watched: Record<string, unknown>;
  seenBefore: Record<string, unknown>;
  lokiMode: LokiMode;
  lokiEpisodes: Record<string, boolean> | string[];
  voting: VotingStateDto;
  watchSession: WatchSessionDto | null;
  spotlight: SpotlightDto;
  reviews: Record<string, ReviewDto[] | Record<string, ReviewDto>>;
  activity?: ActivityEventDto[];
  activityFeed?: ActivityEventDto[];
  activityEvents?: ActivityEventDto[];
  [key: string]: unknown;
}

export type RoomBackupPayload = Record<string, unknown>;

export interface PodiumResponse {
  rankedMovies: Array<Record<string, unknown>>;
  universeAverages: Record<string, unknown> | Array<Record<string, unknown>>;
  awards: Record<string, unknown> | Array<Record<string, unknown>>;
}

// ---------- REST Request & Response DTOs (All 33 Endpoints) ----------

export interface CreateRoomRequest {
  code?: string;
  nickname: string;
  avatarColor?: string;
  hostPin: string;
  targetDate?: string;
}

export interface CreateRoomResponse {
  room: RoomSnapshotDto;
  participant: ParticipantDto;
  token: string;
}

export interface RoomExistsResponse {
  exists: boolean;
  title?: string;
  onlineCount?: number;
}

export interface JoinRoomRequest {
  nickname: string;
  avatarColor?: string;
  resumeToken?: string;
  inviteKey?: string;
  hostPin?: string;
}

export interface JoinRoomResponse {
  room: RoomSnapshotDto;
  participant: ParticipantDto;
  token: string;
}

export interface GetRoomResponse {
  room: RoomSnapshotDto;
  serverTime: number;
}

export interface UpdateMeRequest {
  nickname?: string;
  avatarColor?: string;
}

export interface UpdateMeResponse {
  participant: ParticipantDto;
}

export interface ImportRoomResponse {
  room: RoomSnapshotDto;
  version: number;
}

export interface HostAuthResponse {
  isHost: boolean;
}

export interface UpdateSettingsRequest {
  lockProgress?: boolean;
  blindVoting?: boolean;
  targetDate?: string;
  title?: string;
}

export interface UpdateSettingsResponse {
  settings: RoomSettingsDto;
  version: number;
}

export interface CreateCustomMovieRequest {
  title: string;
  shortTitle?: string;
  year: number;
  minutes: number;
  universe: string;
  description?: string;
  posterUrl?: string;
  icon?: string;
}

export interface CreateCustomMovieResponse {
  movie: MovieDto;
  version: number;
}

export interface DeleteMovieResponse {
  removedMovieId: string;
  version: number;
}

export interface SetWatchedResponse {
  watched: Record<string, unknown>;
  version: number;
}

export interface SetSeenBeforeResponse {
  seenBefore: Record<string, unknown>;
  version: number;
}

export interface PatchLokiRequest {
  mode?: LokiMode;
  episodeToggle?: {
    id: string;
    watched: boolean;
  };
}

export interface PatchLokiResponse {
  lokiMode: LokiMode;
  lokiEpisodes: Record<string, boolean> | string[];
  version: number;
}

export interface OpenVotingRequest {
  blind?: boolean;
  resetExistingVotes?: boolean;
}

export interface VotingResponse {
  voting: VotingStateDto;
  version: number;
}

export type TiebreakRequest =
  | { mode: 'random' }
  | { mode: 'manual'; movieId: string };

export interface TiebreakResponse {
  voting: VotingStateDto;
  winnerMovieId: string;
  candidates: string[];
  version: number;
}

export interface WatchSessionResponse {
  watchSession: WatchSessionDto | null;
  serverTime?: number;
  version: number;
}

export interface PlaybackControlRequest {
  action: PlaybackAction;
  positionSec?: number;
  reason?: string;
}

export interface FinishWatchSessionRequest {
  markWatched?: boolean;
  promptReviews?: boolean;
}

export interface SpotlightRequest {
  active: boolean;
  movieId?: string;
}

export interface SpotlightResponse {
  spotlight: SpotlightDto;
  version: number;
}

export interface UpsertReviewRequest {
  stars: number;
  comment?: string;
  hasSpoilers?: boolean;
}

export interface ReviewResponse {
  reviews: ReviewDto[] | Record<string, ReviewDto>;
  averageRating: number | null;
  version: number;
}

// ---------- WebSocket Protocol (6 Client -> Server, 16 Server -> Client) ----------

export interface ClientWsPayloadMap {
  'room:subscribe': { roomCode: string; token: string };
  'time:ping': { clientSentAt: number };
  'presence:heartbeat': Record<string, never>;
  'reaction:send': { emoji: ReactionEmoji | string };
  'watch:pause_request': { reason?: string };
  'spotlight:update': { active: boolean; movieId?: string };
}

export type ClientWsEventType = keyof ClientWsPayloadMap;

export type ClientWsEvent = {
  [K in ClientWsEventType]: { type: K; payload: ClientWsPayloadMap[K] };
}[ClientWsEventType];

export interface ServerWsPayloadMap {
  'room:snapshot': { room: RoomSnapshotDto; serverTime: number };
  'time:pong': { clientSentAt: number; serverTime: number };
  'presence:updated': { participants: ParticipantDto[] };
  'settings:updated': { settings: RoomSettingsDto; version: number };
  'movies:updated': { movies: MovieDto[]; version: number };
  'progress:updated': {
    watched: Record<string, unknown>;
    lokiMode: LokiMode;
    lokiEpisodes: Record<string, boolean> | string[];
    seenBefore: Record<string, unknown>;
    version: number;
  };
  'voting:updated': { voting: VotingStateDto; version: number };
  'voting:tiebreak_draw': {
    candidates: string[];
    winnerMovieId: string;
    voting: VotingStateDto;
    version: number;
  };
  'watch_session:updated': {
    watchSession: WatchSessionDto | null;
    serverTime: number;
    version: number;
  };
  'watch_session:pause_requested': {
    byParticipantId: string;
    byName: string;
    reason?: string;
    at: number | string;
  };
  'spotlight:updated': { spotlight: SpotlightDto; version: number };
  'review:updated': {
    movieId: string;
    reviews: ReviewDto[] | Record<string, ReviewDto>;
    version: number;
  };
  'review:prompt': { movieId: string; movieTitle: string };
  'reaction:burst': {
    id: string;
    emoji: ReactionEmoji | string;
    byParticipantId: string;
    byName: string;
    at: number | string;
  };
  'activity:appended': { event: ActivityEventDto };
  error: { code: ErrorCode | string; message: string };
}

export type ServerWsEventType = keyof ServerWsPayloadMap;

export type ServerWsEvent = {
  [K in ServerWsEventType]: { type: K; payload: ServerWsPayloadMap[K] };
}[ServerWsEventType];
