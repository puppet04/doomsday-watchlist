import type {
  AddMovieRequest,
  AddMovieResponse,
  CatalogResponse,
  CatalogSearchResponse,
  CreateRoomRequest,
  CreateRoomResponse,
  DeleteMovieResponse,
  ErrorCode,
  ErrorEnvelope,
  FinishWatchSessionRequest,
  FinishWatchSessionResponse,
  GetPodiumResponse,
  GetRoomResponse,
  HealthResponse,
  HostAuthResponse,
  HostLeaveResponse,
  ImportRoomResponse,
  JoinRoomRequest,
  JoinRoomResponse,
  PlaybackWatchSessionRequest,
  ReviewMutationResponse,
  RoomBackupPayload,
  RoomExistsResponse,
  RoomInviteResponse,
  SetSeenBeforeResponse,
  SetWatchedResponse,
  TmdbSearchResponse,
  UpdateLokiRequest,
  UpdateLokiResponse,
  UpdateMeRequest,
  UpdateMeResponse,
  UpdateSettingsRequest,
  UpdateSettingsResponse,
  UpdateSpotlightRequest,
  UpdateSpotlightResponse,
  UpsertReviewRequest,
  VotingMutationResponse,
  VotingTiebreakResponse,
  WatchSessionMutationResponse,
  WatchSessionTimedResponse,
} from '@doomsday/shared';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ErrorCode | string;
  readonly details?: unknown;

  constructor(status: number, code: ErrorCode | string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export class HttpClient {
  constructor(private readonly baseUrl: string) {}

  private async request<T>(
    method: string,
    path: string,
    opts: { token?: string | null; body?: unknown; timeoutMs?: number } = {}
  ): Promise<T> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (opts.token) {
      headers.Authorization = `Bearer ${opts.token}`;
    }
    if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method,
        headers,
        credentials: 'include',
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(opts.timeoutMs ?? 45_000),
      });
    } catch (err) {
      const name = (err as { name?: string } | null)?.name;
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new ApiClientError(
          408,
          'NETWORK_ERROR',
          'Tempo esgotado ao conectar no servidor. Ele pode estar acordando — tente novamente em alguns segundos.'
        );
      }
      throw new ApiClientError(
        0,
        'NETWORK_ERROR',
        'Não foi possível conectar ao servidor no momento. Tente novamente em instantes.'
      );
    }

    const text = await res.text();
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
    }

    if (!res.ok) {
      const env = parsed as Partial<ErrorEnvelope> | null;
      const code = env?.error?.code ?? 'NETWORK_ERROR';
      const message = env?.error?.message ?? `Erro na requisição (${res.status}).`;
      throw new ApiClientError(res.status, code, message, env?.error?.details);
    }

    return parsed as T;
  }

  getHealth(timeoutMs = 20_000): Promise<HealthResponse> {
    return this.request<HealthResponse>('GET', '/api/health', { timeoutMs });
  }

  getCatalog(): Promise<CatalogResponse> {
    return this.request<CatalogResponse>('GET', '/api/catalog/doomsday');
  }

  searchTmdb(token: string, query: string): Promise<TmdbSearchResponse> {
    return this.request<TmdbSearchResponse>(
      'GET',
      `/api/tmdb/search?q=${encodeURIComponent(query)}`,
      { token }
    );
  }

  searchCatalog(token: string, query: string): Promise<CatalogSearchResponse> {
    return this.request<CatalogSearchResponse>(
      'GET',
      `/api/catalog/search?q=${encodeURIComponent(query)}`,
      { token }
    );
  }

  createRoom(input: CreateRoomRequest): Promise<CreateRoomResponse> {
    return this.request<CreateRoomResponse>('POST', '/api/rooms', { body: input });
  }

  roomExists(code: string, inviteKey?: string): Promise<RoomExistsResponse> {
    const qs = inviteKey ? `?inviteKey=${encodeURIComponent(inviteKey)}` : '';
    return this.request<RoomExistsResponse>(
      'GET',
      `/api/rooms/${encodeURIComponent(code)}/exists${qs}`
    );
  }

  getInviteKey(code: string, token: string): Promise<RoomInviteResponse> {
    return this.request<RoomInviteResponse>(
      'GET',
      `/api/rooms/${encodeURIComponent(code)}/invite`,
      { token }
    );
  }

  rotateInviteKey(code: string, token: string): Promise<RoomInviteResponse> {
    return this.request<RoomInviteResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/invite/rotate`,
      { token }
    );
  }

  joinRoom(code: string, input: JoinRoomRequest): Promise<JoinRoomResponse> {
    return this.request<JoinRoomResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/join`,
      { body: input }
    );
  }

  getRoom(code: string, token: string): Promise<GetRoomResponse> {
    return this.request<GetRoomResponse>('GET', `/api/rooms/${encodeURIComponent(code)}`, {
      token,
    });
  }

  updateMe(code: string, token: string, input: UpdateMeRequest): Promise<UpdateMeResponse> {
    return this.request<UpdateMeResponse>(
      'PATCH',
      `/api/rooms/${encodeURIComponent(code)}/me`,
      { token, body: input }
    );
  }

  exportRoom(code: string, token: string): Promise<RoomBackupPayload> {
    return this.request<RoomBackupPayload>(
      'GET',
      `/api/rooms/${encodeURIComponent(code)}/export`,
      { token }
    );
  }

  importRoom(
    code: string,
    token: string,
    backup: unknown
  ): Promise<ImportRoomResponse> {
    return this.request<ImportRoomResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/import`,
      { token, body: { backup } }
    );
  }

  hostAuth(code: string, token: string, pin: string): Promise<HostAuthResponse> {
    return this.request<HostAuthResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/host/auth`,
      { token, body: { pin } }
    );
  }

  hostLeave(code: string, token: string): Promise<HostLeaveResponse> {
    return this.request<HostLeaveResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/host/leave`,
      { token }
    );
  }

  updateSettings(
    code: string,
    token: string,
    input: UpdateSettingsRequest
  ): Promise<UpdateSettingsResponse> {
    return this.request<UpdateSettingsResponse>(
      'PATCH',
      `/api/rooms/${encodeURIComponent(code)}/settings`,
      { token, body: input }
    );
  }

  addMovie(code: string, token: string, input: AddMovieRequest): Promise<AddMovieResponse> {
    return this.request<AddMovieResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/movies`,
      { token, body: input }
    );
  }

  deleteMovie(
    code: string,
    token: string,
    movieId: string
  ): Promise<DeleteMovieResponse> {
    return this.request<DeleteMovieResponse>(
      'DELETE',
      `/api/rooms/${encodeURIComponent(code)}/movies/${encodeURIComponent(movieId)}`,
      { token }
    );
  }

  setWatched(
    code: string,
    token: string,
    movieId: string,
    watched: boolean
  ): Promise<SetWatchedResponse> {
    return this.request<SetWatchedResponse>(
      'PUT',
      `/api/rooms/${encodeURIComponent(code)}/movies/${encodeURIComponent(movieId)}/watched`,
      { token, body: { watched } }
    );
  }

  setSeenBefore(
    code: string,
    token: string,
    movieId: string,
    seen: boolean
  ): Promise<SetSeenBeforeResponse> {
    return this.request<SetSeenBeforeResponse>(
      'PUT',
      `/api/rooms/${encodeURIComponent(code)}/movies/${encodeURIComponent(movieId)}/seen-before`,
      { token, body: { seen } }
    );
  }

  patchLoki(
    code: string,
    token: string,
    input: UpdateLokiRequest
  ): Promise<UpdateLokiResponse> {
    return this.request<UpdateLokiResponse>(
      'PATCH',
      `/api/rooms/${encodeURIComponent(code)}/loki`,
      { token, body: input }
    );
  }

  openVoting(
    code: string,
    token: string,
    opts: { blind?: boolean; resetExistingVotes?: boolean }
  ): Promise<VotingMutationResponse> {
    return this.request<VotingMutationResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/voting/open`,
      { token, body: opts }
    );
  }

  revealVoting(code: string, token: string): Promise<VotingMutationResponse> {
    return this.request<VotingMutationResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/voting/reveal`,
      { token }
    );
  }

  tiebreakVoting(
    code: string,
    token: string,
    input: { mode: 'random' } | { mode: 'manual'; movieId: string }
  ): Promise<VotingTiebreakResponse> {
    return this.request<VotingTiebreakResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/voting/tiebreak`,
      { token, body: input }
    );
  }

  resetVoting(code: string, token: string): Promise<VotingMutationResponse> {
    return this.request<VotingMutationResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/voting/reset`,
      { token }
    );
  }

  castVote(code: string, token: string, movieId: string): Promise<VotingMutationResponse> {
    return this.request<VotingMutationResponse>(
      'PUT',
      `/api/rooms/${encodeURIComponent(code)}/voting/vote`,
      { token, body: { movieId } }
    );
  }

  removeVote(code: string, token: string): Promise<VotingMutationResponse> {
    return this.request<VotingMutationResponse>(
      'DELETE',
      `/api/rooms/${encodeURIComponent(code)}/voting/vote`,
      { token }
    );
  }

  startWatchSession(
    code: string,
    token: string,
    movieId: string
  ): Promise<WatchSessionMutationResponse> {
    return this.request<WatchSessionMutationResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/watch-session/start`,
      { token, body: { movieId } }
    );
  }

  setWatchReady(
    code: string,
    token: string,
    ready: boolean
  ): Promise<WatchSessionMutationResponse> {
    return this.request<WatchSessionMutationResponse>(
      'PUT',
      `/api/rooms/${encodeURIComponent(code)}/watch-session/ready`,
      { token, body: { ready } }
    );
  }

  startWatchCountdown(
    code: string,
    token: string,
    countdownSeconds: 3 | 5 = 3
  ): Promise<WatchSessionTimedResponse> {
    return this.request<WatchSessionTimedResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/watch-session/countdown`,
      { token, body: { countdownSeconds } }
    );
  }

  controlWatchPlayback(
    code: string,
    token: string,
    input: PlaybackWatchSessionRequest
  ): Promise<WatchSessionTimedResponse> {
    return this.request<WatchSessionTimedResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/watch-session/playback`,
      { token, body: input }
    );
  }

  finishWatchSession(
    code: string,
    token: string,
    input: FinishWatchSessionRequest
  ): Promise<FinishWatchSessionResponse> {
    return this.request<FinishWatchSessionResponse>(
      'POST',
      `/api/rooms/${encodeURIComponent(code)}/watch-session/finish`,
      { token, body: input }
    );
  }

  updateSpotlight(
    code: string,
    token: string,
    input: UpdateSpotlightRequest
  ): Promise<UpdateSpotlightResponse> {
    return this.request<UpdateSpotlightResponse>(
      'PATCH',
      `/api/rooms/${encodeURIComponent(code)}/spotlight`,
      { token, body: input }
    );
  }

  upsertReview(
    code: string,
    token: string,
    movieId: string,
    input: UpsertReviewRequest
  ): Promise<ReviewMutationResponse> {
    return this.request<ReviewMutationResponse>(
      'PUT',
      `/api/rooms/${encodeURIComponent(code)}/movies/${encodeURIComponent(movieId)}/review`,
      { token, body: input }
    );
  }

  deleteReview(
    code: string,
    token: string,
    movieId: string
  ): Promise<ReviewMutationResponse> {
    return this.request<ReviewMutationResponse>(
      'DELETE',
      `/api/rooms/${encodeURIComponent(code)}/movies/${encodeURIComponent(movieId)}/review`,
      { token }
    );
  }

  getPodium(code: string, token: string): Promise<GetPodiumResponse> {
    return this.request<GetPodiumResponse>(
      'GET',
      `/api/rooms/${encodeURIComponent(code)}/podium`,
      { token }
    );
  }
}
