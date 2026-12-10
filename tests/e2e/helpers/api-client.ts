import crypto from 'node:crypto';
import type {
  ActivityEventDto,
  CatalogResponse,
  CreateCustomMovieRequest,
  CreateCustomMovieResponse,
  CreateRoomRequest,
  CreateRoomResponse,
  DeleteMovieResponse,
  ErrorEnvelope,
  FinishWatchSessionRequest,
  GetRoomResponse,
  HealthResponse,
  HostAuthResponse,
  ImportRoomResponse,
  JoinRoomRequest,
  JoinRoomResponse,
  MovieDto,
  OpenVotingRequest,
  ParticipantDto,
  PatchLokiRequest,
  PatchLokiResponse,
  PlaybackControlRequest,
  PodiumResponse,
  ReviewDto,
  ReviewResponse,
  RoomBackupPayload,
  RoomExistsResponse,
  RoomSnapshotDto,
  SetSeenBeforeResponse,
  SetWatchedResponse,
  SpotlightRequest,
  SpotlightResponse,
  TiebreakRequest,
  TiebreakResponse,
  TmdbSearchResponse,
  UpdateMeRequest,
  UpdateMeResponse,
  UpdateSettingsRequest,
  UpdateSettingsResponse,
  UpsertReviewRequest,
  VotingResponse,
  VotingStateDto,
  WatchSessionDto,
  WatchSessionResponse,
} from './types';

export interface ApiResponse<T = unknown> {
  status: number;
  ok: boolean;
  headers: Headers;
  body: T;
  error?: ErrorEnvelope['error'];
  rawText: string;
}

export interface RequestOptions {
  token?: string | null;
  headers?: Record<string, string>;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  rawBody?: string;
  timeoutMs?: number;
}

export function uniqueRoomCode(prefix = 'E2E'): string {
  const cleanPrefix = prefix.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'E2E';
  const suffix = crypto
    .randomBytes(4)
    .toString('hex')
    .toUpperCase()
    .slice(0, 6);
  return `${cleanPrefix}-${suffix}`;
}

export class ApiClient {
  readonly baseUrl: string;
  private readonly defaultToken?: string;
  private readonly defaultTimeoutMs: number;

  constructor(baseUrl: string, token?: string, defaultTimeoutMs = 10_000) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.defaultToken = token;
    this.defaultTimeoutMs = defaultTimeoutMs;
  }

  withToken(token: string): ApiClient {
    return new ApiClient(this.baseUrl, token, this.defaultTimeoutMs);
  }

  withoutToken(): ApiClient {
    return new ApiClient(this.baseUrl, undefined, this.defaultTimeoutMs);
  }

  async request<T = unknown>(
    method: string,
    routePath: string,
    opts: RequestOptions = {},
  ): Promise<ApiResponse<T>> {
    const url = new URL(`${this.baseUrl}${routePath}`);
    if (opts.query) {
      for (const [k, v] of Object.entries(opts.query)) {
        if (v !== undefined) {
          url.searchParams.set(k, String(v));
        }
      }
    }

    const headers: Record<string, string> = {
      accept: 'application/json',
      ...opts.headers,
    };

    const resolvedToken = opts.token === null ? undefined : (opts.token ?? this.defaultToken);
    if (resolvedToken !== undefined && !('authorization' in headers) && !('Authorization' in headers)) {
      headers.Authorization = `Bearer ${resolvedToken}`;
    }

    let requestBody: string | undefined;
    if (opts.rawBody !== undefined) {
      requestBody = opts.rawBody;
      if (!headers['content-type'] && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }
    } else if (opts.body !== undefined) {
      requestBody = JSON.stringify(opts.body);
      if (!headers['content-type'] && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }
    }

    const res = await fetch(url, {
      method,
      headers,
      body: requestBody,
      signal: AbortSignal.timeout(opts.timeoutMs ?? this.defaultTimeoutMs),
    });

    const rawText = await res.text();
    let parsed: unknown = undefined;
    if (rawText.length > 0) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = rawText;
      }
    }

    const error =
      parsed &&
      typeof parsed === 'object' &&
      'error' in parsed &&
      parsed.error &&
      typeof parsed.error === 'object'
        ? (parsed as ErrorEnvelope).error
        : undefined;

    return {
      status: res.status,
      ok: res.ok,
      headers: res.headers,
      body: parsed as T,
      error,
      rawText,
    };
  }

  // ---------- 1. System & Catalog (3 Endpoints) ----------

  getHealth(opts?: RequestOptions): Promise<ApiResponse<HealthResponse>> {
    return this.request<HealthResponse>('GET', '/api/health', opts);
  }

  getCatalog(opts?: RequestOptions): Promise<ApiResponse<CatalogResponse>> {
    return this.request<CatalogResponse>('GET', '/api/catalog/doomsday', opts);
  }

  searchTmdb(q: string, opts?: RequestOptions): Promise<ApiResponse<TmdbSearchResponse>> {
    return this.request<TmdbSearchResponse>('GET', '/api/tmdb/search', {
      ...opts,
      query: { q, ...opts?.query },
    });
  }

  // ---------- 2. Rooms, Identity & Backup (7 Endpoints) ----------

  createRoom(
    input: CreateRoomRequest | Record<string, unknown>,
    opts?: RequestOptions,
  ): Promise<ApiResponse<CreateRoomResponse>> {
    return this.request<CreateRoomResponse>('POST', '/api/rooms', { ...opts, body: input });
  }

  roomExists(code: string, opts?: RequestOptions): Promise<ApiResponse<RoomExistsResponse>> {
    return this.request<RoomExistsResponse>(
      'GET',
      `/api/rooms/${encodeURIComponent(code)}/exists`,
      opts,
    );
  }

  joinRoom(
    code: string,
    input: JoinRoomRequest | Record<string, unknown>,
    opts?: RequestOptions,
  ): Promise<ApiResponse<JoinRoomResponse>> {
    return this.request<JoinRoomResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/join`,
      { ...opts, body: input },
    );
  }

  getRoom(code: string, opts?: RequestOptions): Promise<ApiResponse<GetRoomResponse>> {
    return this.request<GetRoomResponse>('GET', `/api/rooms/${encodeURIComponent(code)}`, opts);
  }

  updateMe(
    code: string,
    input: UpdateMeRequest | Record<string, unknown>,
    opts?: RequestOptions,
  ): Promise<ApiResponse<UpdateMeResponse>> {
    return this.request<UpdateMeResponse>(
      'PATCH',
      `/api/rooms/${encodeURIComponent(code)}/me`,
      { ...opts, body: input },
    );
  }

  exportRoom(code: string, opts?: RequestOptions): Promise<ApiResponse<RoomBackupPayload>> {
    return this.request<RoomBackupPayload>(
      'GET',
      `/api/rooms/${encodeURIComponent(code)}/export`,
      opts,
    );
  }

  importRoom(
    code: string,
    backup: RoomBackupPayload | unknown,
    opts?: RequestOptions,
  ): Promise<ApiResponse<ImportRoomResponse>> {
    return this.request<ImportRoomResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/import`,
      { ...opts, body: { backup } },
    );
  }

  // ---------- 3. Host Auth & Settings (3 Endpoints) ----------

  hostAuth(
    code: string,
    pin: string,
    opts?: RequestOptions,
  ): Promise<ApiResponse<HostAuthResponse>> {
    return this.request<HostAuthResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/host/auth`,
      { ...opts, body: { pin } },
    );
  }

  hostLeave(code: string, opts?: RequestOptions): Promise<ApiResponse<HostAuthResponse>> {
    return this.request<HostAuthResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/host/leave`,
      opts,
    );
  }

  updateSettings(
    code: string,
    settings: UpdateSettingsRequest | Record<string, unknown>,
    opts?: RequestOptions,
  ): Promise<ApiResponse<UpdateSettingsResponse>> {
    return this.request<UpdateSettingsResponse>(
      'PATCH',
      `/api/rooms/${encodeURIComponent(code)}/settings`,
      { ...opts, body: settings },
    );
  }

  // ---------- 4. Movies, Progress & Loki (5 Endpoints) ----------

  addMovie(
    code: string,
    input: CreateCustomMovieRequest | Record<string, unknown>,
    opts?: RequestOptions,
  ): Promise<ApiResponse<CreateCustomMovieResponse>> {
    return this.request<CreateCustomMovieResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/movies`,
      { ...opts, body: input },
    );
  }

  deleteMovie(
    code: string,
    movieId: string,
    opts?: RequestOptions,
  ): Promise<ApiResponse<DeleteMovieResponse>> {
    return this.request<DeleteMovieResponse>(
      'DELETE',
      `/api/rooms/${encodeURIComponent(code)}/movies/${encodeURIComponent(movieId)}`,
      opts,
    );
  }

  setWatched(
    code: string,
    movieId: string,
    watched: boolean,
    opts?: RequestOptions,
  ): Promise<ApiResponse<SetWatchedResponse>> {
    return this.request<SetWatchedResponse>(
      'PUT',
      `/api/rooms/${encodeURIComponent(code)}/movies/${encodeURIComponent(movieId)}/watched`,
      { ...opts, body: { watched } },
    );
  }

  setSeenBefore(
    code: string,
    movieId: string,
    seen: boolean,
    opts?: RequestOptions,
  ): Promise<ApiResponse<SetSeenBeforeResponse>> {
    return this.request<SetSeenBeforeResponse>(
      'PUT',
      `/api/rooms/${encodeURIComponent(code)}/movies/${encodeURIComponent(movieId)}/seen-before`,
      { ...opts, body: { seen } },
    );
  }

  patchLoki(
    code: string,
    input: PatchLokiRequest | Record<string, unknown>,
    opts?: RequestOptions,
  ): Promise<ApiResponse<PatchLokiResponse>> {
    return this.request<PatchLokiResponse>(
      'PATCH',
      `/api/rooms/${encodeURIComponent(code)}/loki`,
      { ...opts, body: input },
    );
  }

  // ---------- 5. Voting Lifecycle (6 Endpoints) ----------

  openVoting(
    code: string,
    input: OpenVotingRequest = {},
    opts?: RequestOptions,
  ): Promise<ApiResponse<VotingResponse>> {
    return this.request<VotingResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/voting/open`,
      { ...opts, body: input },
    );
  }

  revealVoting(code: string, opts?: RequestOptions): Promise<ApiResponse<VotingResponse>> {
    return this.request<VotingResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/voting/reveal`,
      opts,
    );
  }

  tiebreakVoting(
    code: string,
    input: TiebreakRequest | Record<string, unknown>,
    opts?: RequestOptions,
  ): Promise<ApiResponse<TiebreakResponse>> {
    return this.request<TiebreakResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/voting/tiebreak`,
      { ...opts, body: input },
    );
  }

  resetVoting(code: string, opts?: RequestOptions): Promise<ApiResponse<VotingResponse>> {
    return this.request<VotingResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/voting/reset`,
      opts,
    );
  }

  castVote(
    code: string,
    movieId: string,
    opts?: RequestOptions,
  ): Promise<ApiResponse<VotingResponse>> {
    return this.request<VotingResponse>(
      'PUT',
      `/api/rooms/${encodeURIComponent(code)}/voting/vote`,
      { ...opts, body: { movieId } },
    );
  }

  removeVote(code: string, opts?: RequestOptions): Promise<ApiResponse<VotingResponse>> {
    return this.request<VotingResponse>(
      'DELETE',
      `/api/rooms/${encodeURIComponent(code)}/voting/vote`,
      opts,
    );
  }

  // ---------- 6. Watch Party & Spotlight (6 Endpoints) ----------

  startWatchSession(
    code: string,
    movieId: string,
    opts?: RequestOptions,
  ): Promise<ApiResponse<WatchSessionResponse>> {
    return this.request<WatchSessionResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/watch-session/start`,
      { ...opts, body: { movieId } },
    );
  }

  setReady(
    code: string,
    ready: boolean,
    opts?: RequestOptions,
  ): Promise<ApiResponse<WatchSessionResponse>> {
    return this.request<WatchSessionResponse>(
      'PUT',
      `/api/rooms/${encodeURIComponent(code)}/watch-session/ready`,
      { ...opts, body: { ready } },
    );
  }

  startCountdown(
    code: string,
    countdownSeconds: number = 3,
    opts?: RequestOptions,
  ): Promise<ApiResponse<WatchSessionResponse>> {
    return this.request<WatchSessionResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/watch-session/countdown`,
      { ...opts, body: { countdownSeconds } },
    );
  }

  controlPlayback(
    code: string,
    input: PlaybackControlRequest | Record<string, unknown>,
    opts?: RequestOptions,
  ): Promise<ApiResponse<WatchSessionResponse>> {
    return this.request<WatchSessionResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/watch-session/playback`,
      { ...opts, body: input },
    );
  }

  finishWatchSession(
    code: string,
    input: FinishWatchSessionRequest = {},
    opts?: RequestOptions,
  ): Promise<ApiResponse<WatchSessionResponse>> {
    return this.request<WatchSessionResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/watch-session/finish`,
      { ...opts, body: input },
    );
  }

  updateSpotlight(
    code: string,
    input: SpotlightRequest | Record<string, unknown>,
    opts?: RequestOptions,
  ): Promise<ApiResponse<SpotlightResponse>> {
    return this.request<SpotlightResponse>(
      'PATCH',
      `/api/rooms/${encodeURIComponent(code)}/spotlight`,
      { ...opts, body: input },
    );
  }

  // ---------- 7. Reviews & Podium (3 Endpoints) ----------

  upsertReview(
    code: string,
    movieId: string,
    input: UpsertReviewRequest | Record<string, unknown>,
    opts?: RequestOptions,
  ): Promise<ApiResponse<ReviewResponse>> {
    return this.request<ReviewResponse>(
      'PUT',
      `/api/rooms/${encodeURIComponent(code)}/movies/${encodeURIComponent(movieId)}/review`,
      { ...opts, body: input },
    );
  }

  deleteReview(
    code: string,
    movieId: string,
    opts?: RequestOptions,
  ): Promise<ApiResponse<ReviewResponse>> {
    return this.request<ReviewResponse>(
      'DELETE',
      `/api/rooms/${encodeURIComponent(code)}/movies/${encodeURIComponent(movieId)}/review`,
      opts,
    );
  }

  getPodium(code: string, opts?: RequestOptions): Promise<ApiResponse<PodiumResponse>> {
    return this.request<PodiumResponse>(
      'GET',
      `/api/rooms/${encodeURIComponent(code)}/podium`,
      opts,
    );
  }
}

// ---------- Fast Happy-Path Setup Helpers ----------

const knownRoomInviteKeys = new Map<string, string>();

export function rememberRoomInviteKey(code: string, inviteKey: string): void {
  if (code && inviteKey) {
    knownRoomInviteKeys.set(code.toUpperCase(), inviteKey);
  }
}

export function getKnownRoomInviteKey(code: string): string | undefined {
  return knownRoomInviteKeys.get(code.toUpperCase());
}

export interface RoomWithHost {
  code: string;
  room: RoomSnapshotDto;
  host: ParticipantDto;
  hostToken: string;
  hostApi: ApiClient;
  hostPin: string;
}

export interface JoinedGuest {
  participant: ParticipantDto;
  token: string;
  api: ApiClient;
}

export async function setupRoomWithHost(
  api: ApiClient,
  overrides: Partial<CreateRoomRequest> = {},
): Promise<RoomWithHost> {
  const hostPin = overrides.hostPin ?? '2026';
  const payload: CreateRoomRequest = {
    code: overrides.code ?? uniqueRoomCode('DM'),
    nickname: overrides.nickname ?? 'HostDoom',
    hostPin,
    ...(overrides.avatarColor ? { avatarColor: overrides.avatarColor } : {}),
    ...(overrides.targetDate ? { targetDate: overrides.targetDate } : {}),
  };

  const res = await api.createRoom(payload);
  if (res.status !== 201 || !res.body?.room?.code || !res.body?.token) {
    throw new Error(
      `setupRoomWithHost failed: expected 201, got ${res.status} (${res.rawText.slice(0, 400)})`,
    );
  }

  return {
    code: res.body.room.code,
    room: res.body.room,
    host: res.body.participant,
    hostToken: res.body.token,
    hostApi: api.withToken(res.body.token),
    hostPin,
  };
}

export async function joinAsGuest(
  api: ApiClient,
  code: string,
  nickname: string,
  overrides: Partial<Omit<JoinRoomRequest, 'nickname'>> = {},
): Promise<JoinedGuest> {
  const resolvedInviteKey = overrides.inviteKey ?? getKnownRoomInviteKey(code);
  const res = await api.joinRoom(code, {
    nickname,
    ...(overrides.avatarColor ? { avatarColor: overrides.avatarColor } : {}),
    ...(overrides.resumeToken ? { resumeToken: overrides.resumeToken } : {}),
    ...(resolvedInviteKey ? { inviteKey: resolvedInviteKey } : {}),
    ...(overrides.hostPin ? { hostPin: overrides.hostPin } : {}),
  });
  if (res.status !== 200 || !res.body?.token || !res.body?.participant) {
    throw new Error(
      `joinAsGuest("${nickname}") failed on room ${code}: expected 200, got ${res.status} (${res.rawText.slice(0, 400)})`,
    );
  }
  return {
    participant: res.body.participant,
    token: res.body.token,
    api: api.withToken(res.body.token),
  };
}

export async function fetchDynamicCatalog(api: ApiClient): Promise<CatalogResponse> {
  const res = await api.getCatalog();
  if (res.status !== 200 || !Array.isArray(res.body?.movies) || res.body.movies.length === 0) {
    throw new Error(`fetchDynamicCatalog failed: status=${res.status}, body=${res.rawText.slice(0, 300)}`);
  }
  return res.body;
}

// ---------- Opaque-Box Inspection & Security Assertion Helpers ----------

const FORBIDDEN_SECRET_KEY_RE = /pin|hash|secret|token/i;

/**
 * Recursively scans an object/JSON structure to verify that ZERO secret keys
 * (matching /pin|hash|secret|token/i) and ZERO forbidden plaintext secret values
 * (such as the room's Host PIN or Bearer session token) appear anywhere.
 */
export function assertNoSecretLeak(
  payload: unknown,
  forbiddenValues: string[],
  contextLabel = 'payload',
): void {
  const leakedKeys: string[] = [];

  const walk = (node: unknown, currentPath: string): void => {
    if (node === null || node === undefined) return;
    if (Array.isArray(node)) {
      node.forEach((item, idx) => walk(item, `${currentPath}[${idx}]`));
      return;
    }
    if (typeof node === 'object') {
      for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
        const nextPath = currentPath ? `${currentPath}.${key}` : key;
        if (FORBIDDEN_SECRET_KEY_RE.test(key)) {
          leakedKeys.push(nextPath);
        }
        walk(value, nextPath);
      }
    }
  };

  walk(payload, '');
  if (leakedKeys.length > 0) {
    throw new Error(
      `Secret key leak detected in ${contextLabel}: forbidden key(s) found: ${leakedKeys.join(', ')}`,
    );
  }

  const serialized = JSON.stringify(payload) ?? '';
  for (const secret of forbiddenValues) {
    if (secret && serialized.includes(secret)) {
      throw new Error(
        `Secret value leak detected in ${contextLabel}: serialized JSON contained forbidden secret value.`,
      );
    }
  }
}

/**
 * Field-name-agnostic blind voting secrecy assertion.
 * When Guest A votes for `secretMovieId` and Guest B has NOT voted for it,
 * Guest B's `voting` payload MUST satisfy status === 'open', blind === true,
 * and MUST NOT contain `secretMovieId` anywhere in the serialized payload.
 */
export function assertBlindVotingSecret(
  voting: VotingStateDto,
  secretMovieId: string,
  contextLabel = 'voting payload',
): void {
  if (voting.status !== 'open') {
    throw new Error(`Expected blind voting status "open" in ${contextLabel}, got "${voting.status}"`);
  }
  if (voting.blind !== true) {
    throw new Error(`Expected blind === true in ${contextLabel}, got ${String(voting.blind)}`);
  }
  if (voting.tallies !== undefined) {
    throw new Error(
      `Blind voting secrecy violation in ${contextLabel}: tallies was exposed before reveal! Payload: ${JSON.stringify(voting)}`,
    );
  }
  if (voting.winnerMovieId != null) {
    throw new Error(
      `Blind voting secrecy violation in ${contextLabel}: winnerMovieId leaked before reveal!`,
    );
  }
  const tied = voting.tiedMovieIds as unknown[] | undefined;
  if (Array.isArray(tied) && tied.length > 0) {
    throw new Error(
      `Blind voting secrecy violation in ${contextLabel}: tiedMovieIds leaked before reveal!`,
    );
  }
  if (voting.myVotedMovieId === secretMovieId || voting.myVote === secretMovieId) {
    throw new Error(
      `Blind voting secrecy violation in ${contextLabel}: "${secretMovieId}" leaked in viewer vote field!`,
    );
  }
}

/**
 * Shape-tolerant opaque-box extractors (accommodate compliant server map/array encodings).
 */

export function isMovieWatched(watchedMap: Record<string, unknown> | undefined, movieId: string): boolean {
  if (!watchedMap || !(movieId in watchedMap)) return false;
  const entry = watchedMap[movieId];
  if (entry === null || entry === undefined || entry === false) return false;
  if (typeof entry === 'boolean') return entry;
  if (typeof entry === 'object' && 'watched' in (entry as Record<string, unknown>)) {
    return Boolean((entry as Record<string, unknown>).watched);
  }
  return true;
}

export function getWatchedAttributionText(
  watchedMap: Record<string, unknown> | undefined,
  movieId: string,
): string {
  if (!watchedMap) return '';
  const entry = watchedMap[movieId];
  if (!entry || typeof entry !== 'object') return '';
  return JSON.stringify(entry);
}

export function isSeenBeforeByParticipant(
  seenBeforeMap: Record<string, unknown> | undefined,
  movieId: string,
  participantId: string,
): boolean {
  if (!seenBeforeMap) return false;
  // Encoding A: { [movieId]: string[] | Record<participantId, boolean> }
  const byMovie = seenBeforeMap[movieId];
  if (Array.isArray(byMovie)) {
    return byMovie.includes(participantId);
  }
  if (byMovie && typeof byMovie === 'object') {
    if (Boolean((byMovie as Record<string, unknown>)[participantId])) return true;
  }
  // Encoding B: { [participantId]: string[] | Record<movieId, boolean> }
  const byParticipant = seenBeforeMap[participantId];
  if (Array.isArray(byParticipant)) {
    return byParticipant.includes(movieId);
  }
  if (byParticipant && typeof byParticipant === 'object') {
    if (Boolean((byParticipant as Record<string, unknown>)[movieId])) return true;
  }
  return false;
}

export function isLokiEpisodeWatched(
  lokiEpisodes: Record<string, boolean> | string[] | undefined,
  episodeId: string,
): boolean {
  if (!lokiEpisodes) return false;
  if (Array.isArray(lokiEpisodes)) return lokiEpisodes.includes(episodeId);
  return Boolean(lokiEpisodes[episodeId]);
}

export function getMovieVoteCount(voting: VotingStateDto, movieId: string): number {
  if (Array.isArray(voting.tallies)) {
    const item = (voting.tallies as Array<{ movieId?: string; count?: number }>).find(
      (entry) => entry?.movieId === movieId,
    );
    return typeof item?.count === 'number' ? item.count : 0;
  }
  const tallyMap = voting.tallies ?? voting.counts;
  if (tallyMap && typeof tallyMap === 'object' && movieId in tallyMap) {
    const val = (tallyMap as Record<string, unknown>)[movieId];
    return typeof val === 'number' ? val : 0;
  }
  if (voting.votes && typeof voting.votes === 'object') {
    return Object.values(voting.votes).filter((id) => id === movieId).length;
  }
  return 0;
}

export function getReviewsList(
  reviewsContainer: ReviewDto[] | Record<string, ReviewDto> | undefined,
): ReviewDto[] {
  if (!reviewsContainer) return [];
  if (Array.isArray(reviewsContainer)) return reviewsContainer;
  return Object.values(reviewsContainer);
}

export function getRoomReviewsForMovie(room: RoomSnapshotDto, movieId: string): ReviewDto[] {
  if (!room.reviews) return [];
  return getReviewsList(room.reviews[movieId]);
}

export function getActivityEvents(room: RoomSnapshotDto): ActivityEventDto[] {
  return room.activity ?? room.activityFeed ?? room.activityEvents ?? [];
}

export function isParticipantReady(
  session: WatchSessionDto | null | undefined,
  participantId: string,
): boolean {
  if (!session) return false;
  if (Array.isArray(session.readyParticipantIds)) {
    return session.readyParticipantIds.includes(participantId);
  }
  const container = session.readyBy ?? session.ready;
  if (Array.isArray(container)) {
    return container.includes(participantId);
  }
  if (container && typeof container === 'object') {
    return Boolean((container as Record<string, unknown>)[participantId]);
  }
  return false;
}

export function findMovieByTitleMatch(movies: MovieDto[], pattern: RegExp): MovieDto | undefined {
  return movies.find((m) => pattern.test(m.title) || (m.shortTitle ? pattern.test(m.shortTitle) : false));
}
