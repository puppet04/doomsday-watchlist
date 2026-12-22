import { z } from 'zod';
import {
  CustomMovieInputSchema,
  HexColorSchema,
  HostPinSchema,
  IsoDateStringSchema,
  LokiEpisodeIdSchema,
  LokiEpisodeSchema,
  LokiModeSchema,
  MediaTypeSchema,
  MovieIdSchema,
  MovieItemSchema,
  NicknameSchema,
  ParticipantSchema,
  PodiumResponseSchema,
  ReviewSchema,
  RoomBackupPayloadSchema,
  RoomCodeSchema,
  RoomSettingsSchema,
  RoomSnapshotSchema,
  SafeHttpUrlSchema,
  SpotlightStateSchema,
  VotingStateSchema,
  WatchedEntrySchema,
  WatchSessionSchema,
} from './schemas.js';

// =============================================================================
// Canonical Error Codes & Envelope
// =============================================================================

export const ERROR_CODES = [
  'INVALID_PIN',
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
  'INVALID_INVITE',
] as const;

export const ErrorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ERROR_MESSAGES_PT_BR: Readonly<Record<ErrorCode, string>> = {
  INVALID_PIN:
    'PIN do Host inválido. Verifique os dígitos e tente novamente.',
  ROOM_ALREADY_EXISTS:
    'Já existe uma sala com esse código. Escolha outro código ou entre na sala existente.',
  ROOM_NOT_FOUND:
    'Sala não encontrada. Confira o código com o Host e tente novamente.',
  UNAUTHORIZED: 'Sessão inválida ou expirada. Entre na sala novamente.',
  FORBIDDEN_HOST_ONLY: 'Ação permitida apenas para o Host da sala.',
  PROGRESS_LOCKED: 'O Host travou a edição de progresso nesta sala.',
  VOTING_NOT_OPEN: 'A votação não está aberta no momento.',
  INVALID_VOTING_TRANSITION:
    'Essa ação de votação não é válida para o estado atual da rodada.',
  MOVIE_ALREADY_WATCHED:
    'Este título já foi marcado como assistido e não pode receber votos.',
  MOVIE_NOT_FOUND: 'Título não encontrado na lista desta sala.',
  WATCH_SESSION_NOT_ACTIVE:
    "Nenhuma sessão de 'Assistindo Agora' está ativa no momento.",
  INVALID_BACKUP: 'Arquivo de backup inválido ou corrompido.',
  TMDB_NOT_CONFIGURED:
    'A busca no TMDB não está ativada neste servidor. Cole a URL do pôster manualmente.',
  RATE_LIMITED:
    'Muitas tentativas em pouco tempo. Aguarde um instante e tente novamente.',
  VALIDATION_ERROR:
    'Dados inválidos. Revise os campos preenchidos e tente novamente.',
  INVALID_INVITE:
    'Convite inválido ou ausente. Peça o link completo de convite ao Host.',
};

export const ERROR_HTTP_STATUS: Readonly<Record<ErrorCode, number>> = {
  INVALID_PIN: 401,
  ROOM_ALREADY_EXISTS: 409,
  ROOM_NOT_FOUND: 404,
  UNAUTHORIZED: 401,
  FORBIDDEN_HOST_ONLY: 403,
  PROGRESS_LOCKED: 403,
  VOTING_NOT_OPEN: 400,
  INVALID_VOTING_TRANSITION: 400,
  MOVIE_ALREADY_WATCHED: 400,
  MOVIE_NOT_FOUND: 404,
  WATCH_SESSION_NOT_ACTIVE: 400,
  INVALID_BACKUP: 400,
  TMDB_NOT_CONFIGURED: 503,
  RATE_LIMITED: 429,
  VALIDATION_ERROR: 400,
  INVALID_INVITE: 403,
};

export const ErrorEnvelopeSchema = z.object({
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string().min(1),
    details: z.unknown().optional(),
  }),
});
export type ErrorEnvelope = z.infer<typeof ErrorEnvelopeSchema>;

export function createErrorEnvelope(
  code: ErrorCode,
  message?: string,
  details?: unknown
): ErrorEnvelope {
  return {
    error: {
      code,
      message: message && message.trim().length > 0 ? message : ERROR_MESSAGES_PT_BR[code],
      ...(details !== undefined ? { details } : {}),
    },
  };
}

// =============================================================================
// 1. GET /api/health
// =============================================================================

export const DbModeSchema = z.enum(['sqlite', 'turso']);
export type DbMode = z.infer<typeof DbModeSchema>;

export const HealthResponseSchema = z.object({
  status: z.literal('ok'),
  serverTime: z.number().int().nonnegative(),
  dbMode: DbModeSchema,
  persistent: z.boolean(),
  ephemeralWarning: z.boolean(),
  tmdbEnabled: z.boolean(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

// =============================================================================
// 2. GET /api/catalog/doomsday
// =============================================================================

export const CatalogResponseSchema = z.object({
  movies: z.array(MovieItemSchema),
  lokiEpisodes: z.array(LokiEpisodeSchema),
  defaultTargetDate: IsoDateStringSchema,
});
export type CatalogResponse = z.infer<typeof CatalogResponseSchema>;

// =============================================================================
// 3. GET /api/tmdb/search?q=<query>
// =============================================================================

export const TmdbSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(100),
});
export type TmdbSearchQuery = z.infer<typeof TmdbSearchQuerySchema>;

export const TmdbSearchResultSchema = z.object({
  tmdbId: z.number().int().positive(),
  title: z.string().min(1),
  year: z.string(),
  posterUrl: SafeHttpUrlSchema.nullable(),
  overview: z.string(),
  mediaType: MediaTypeSchema,
});
export type TmdbSearchResult = z.infer<typeof TmdbSearchResultSchema>;

export const TmdbSearchResponseSchema = z.object({
  results: z.array(TmdbSearchResultSchema),
});
export type TmdbSearchResponse = z.infer<typeof TmdbSearchResponseSchema>;

// 3b. GET /api/catalog/search?q=<query or Letterboxd/IMDb/TMDB URL>
export const CatalogSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
});
export type CatalogSearchQuery = z.infer<typeof CatalogSearchQuerySchema>;

export const CatalogSearchSourceSchema = z.enum(['tmdb', 'imdb', 'tvmaze']);
export type CatalogSearchSource = z.infer<typeof CatalogSearchSourceSchema>;

export const CatalogSearchResultSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  originalTitle: z.string().optional(),
  year: z.string(),
  minutes: z.number().int().positive().max(2000).nullable(),
  posterUrl: SafeHttpUrlSchema.nullable(),
  overview: z.string(),
  mediaType: MediaTypeSchema,
  source: CatalogSearchSourceSchema,
  tmdbId: z.number().int().positive().nullable().optional(),
  imdbId: z.string().nullable().optional(),
});
export type CatalogSearchResult = z.infer<typeof CatalogSearchResultSchema>;

export const CatalogSearchResponseSchema = z.object({
  results: z.array(CatalogSearchResultSchema),
});
export type CatalogSearchResponse = z.infer<typeof CatalogSearchResponseSchema>;

// =============================================================================
// 4–8. Room Lifecycle & Participant Profile
// =============================================================================

// 4. POST /api/rooms
export const CreateRoomRequestSchema = z.object({
  code: RoomCodeSchema.optional(),
  nickname: NicknameSchema,
  avatarColor: HexColorSchema.optional(),
  hostPin: HostPinSchema,
  targetDate: IsoDateStringSchema.optional(),
  requireInviteKey: z.boolean().optional(),
});
export type CreateRoomRequest = z.infer<typeof CreateRoomRequestSchema>;

export const CreateRoomResponseSchema = z.object({
  room: RoomSnapshotSchema,
  participant: ParticipantSchema,
  token: z.string().min(1),
  inviteKey: z.string().min(1).nullable().optional(),
});
export type CreateRoomResponse = z.infer<typeof CreateRoomResponseSchema>;

// 5. GET /api/rooms/:code/exists
export const RoomExistsResponseSchema = z.object({
  exists: z.boolean(),
  title: z.string().optional(),
  onlineCount: z.number().int().nonnegative().optional(),
});
export type RoomExistsResponse = z.infer<typeof RoomExistsResponseSchema>;

// 5b. GET/POST /api/rooms/:code/invite
export const RoomInviteResponseSchema = z.object({
  inviteKey: z.string().min(1).nullable(),
});
export type RoomInviteResponse = z.infer<typeof RoomInviteResponseSchema>;

// 6. POST /api/rooms/:code/join
export const JoinRoomRequestSchema = z.object({
  nickname: NicknameSchema,
  avatarColor: HexColorSchema.optional(),
  resumeToken: z.string().min(1).optional(),
  inviteKey: z.string().trim().min(1).max(128).optional(),
  hostPin: HostPinSchema.optional(),
});
export type JoinRoomRequest = z.infer<typeof JoinRoomRequestSchema>;

export const JoinRoomResponseSchema = z.object({
  room: RoomSnapshotSchema,
  participant: ParticipantSchema,
  token: z.string().min(1),
});
export type JoinRoomResponse = z.infer<typeof JoinRoomResponseSchema>;

// 7. GET /api/rooms/:code
export const GetRoomResponseSchema = z.object({
  room: RoomSnapshotSchema,
  serverTime: z.number().int().nonnegative(),
});
export type GetRoomResponse = z.infer<typeof GetRoomResponseSchema>;

// 8. PATCH /api/rooms/:code/me
export const UpdateMeRequestSchema = z
  .object({
    nickname: NicknameSchema.optional(),
    avatarColor: HexColorSchema.optional(),
  })
  .refine(
    (data) => data.nickname !== undefined || data.avatarColor !== undefined,
    { message: 'Informe ao menos um campo (nickname ou avatarColor).' }
  );
export type UpdateMeRequest = z.infer<typeof UpdateMeRequestSchema>;

export const UpdateMeResponseSchema = z.object({
  participant: ParticipantSchema,
});
export type UpdateMeResponse = z.infer<typeof UpdateMeResponseSchema>;

// =============================================================================
// 9–10. Room Backup Export & Import
// =============================================================================

// 9. GET /api/rooms/:code/export -> RoomBackupPayloadSchema
export const ExportRoomResponseSchema = RoomBackupPayloadSchema;
export type ExportRoomResponse = z.infer<typeof ExportRoomResponseSchema>;

// 10. POST /api/rooms/:code/import
export const ImportRoomRequestSchema = z.object({
  backup: RoomBackupPayloadSchema,
});
export type ImportRoomRequest = z.infer<typeof ImportRoomRequestSchema>;

export const ImportRoomResponseSchema = z.object({
  room: RoomSnapshotSchema,
  version: z.number().int().nonnegative(),
});
export type ImportRoomResponse = z.infer<typeof ImportRoomResponseSchema>;

// =============================================================================
// 11–13. Host Auth & Settings
// =============================================================================

// 11. POST /api/rooms/:code/host/auth
export const HostAuthRequestSchema = z.object({
  pin: HostPinSchema,
});
export type HostAuthRequest = z.infer<typeof HostAuthRequestSchema>;

export const HostAuthResponseSchema = z.object({
  isHost: z.literal(true),
});
export type HostAuthResponse = z.infer<typeof HostAuthResponseSchema>;

// 12. POST /api/rooms/:code/host/leave
export const HostLeaveResponseSchema = z.object({
  isHost: z.literal(false),
});
export type HostLeaveResponse = z.infer<typeof HostLeaveResponseSchema>;

// 13. PATCH /api/rooms/:code/settings
export const UpdateSettingsRequestSchema = z
  .object({
    lockProgress: z.boolean().optional(),
    blindVoting: z.boolean().optional(),
    targetDate: IsoDateStringSchema.optional(),
    title: z.string().trim().min(1).max(80).optional(),
  })
  .refine(
    (data) =>
      data.lockProgress !== undefined ||
      data.blindVoting !== undefined ||
      data.targetDate !== undefined ||
      data.title !== undefined,
    { message: 'Informe ao menos uma configuração para atualizar.' }
  );
export type UpdateSettingsRequest = z.infer<typeof UpdateSettingsRequestSchema>;

export const UpdateSettingsResponseSchema = z.object({
  settings: RoomSettingsSchema,
  version: z.number().int().nonnegative(),
});
export type UpdateSettingsResponse = z.infer<typeof UpdateSettingsResponseSchema>;

// =============================================================================
// 14–15. Custom Movies
// =============================================================================

// 14. POST /api/rooms/:code/movies
export const AddMovieRequestSchema = CustomMovieInputSchema;
export type AddMovieRequest = z.infer<typeof AddMovieRequestSchema>;

export const AddMovieResponseSchema = z.object({
  movie: MovieItemSchema,
  version: z.number().int().nonnegative(),
});
export type AddMovieResponse = z.infer<typeof AddMovieResponseSchema>;

// 15. DELETE /api/rooms/:code/movies/:id
export const DeleteMovieResponseSchema = z.object({
  removedMovieId: MovieIdSchema,
  version: z.number().int().nonnegative(),
});
export type DeleteMovieResponse = z.infer<typeof DeleteMovieResponseSchema>;

// =============================================================================
// 16–18. Progress, Seen Before & Loki Tracker
// =============================================================================

// 16. PUT /api/rooms/:code/movies/:id/watched
export const SetWatchedRequestSchema = z.object({
  watched: z.boolean(),
});
export type SetWatchedRequest = z.infer<typeof SetWatchedRequestSchema>;

export const SetWatchedResponseSchema = z.object({
  watched: z.record(z.string(), WatchedEntrySchema),
  version: z.number().int().nonnegative(),
});
export type SetWatchedResponse = z.infer<typeof SetWatchedResponseSchema>;

// 17. PUT /api/rooms/:code/movies/:id/seen-before
export const SetSeenBeforeRequestSchema = z.object({
  seen: z.boolean(),
});
export type SetSeenBeforeRequest = z.infer<typeof SetSeenBeforeRequestSchema>;

export const SetSeenBeforeResponseSchema = z.object({
  seenBefore: z.record(z.string(), z.array(z.string())),
  version: z.number().int().nonnegative(),
});
export type SetSeenBeforeResponse = z.infer<typeof SetSeenBeforeResponseSchema>;

// 18. PATCH /api/rooms/:code/loki
export const UpdateLokiRequestSchema = z
  .object({
    mode: LokiModeSchema.optional(),
    episodeToggle: z
      .object({
        id: LokiEpisodeIdSchema,
        watched: z.boolean(),
      })
      .optional(),
  })
  .refine((data) => data.mode !== undefined || data.episodeToggle !== undefined, {
    message: 'Informe mode ou episodeToggle.',
  });
export type UpdateLokiRequest = z.infer<typeof UpdateLokiRequestSchema>;

export const UpdateLokiResponseSchema = z.object({
  lokiMode: LokiModeSchema,
  lokiEpisodes: z.record(z.string(), z.boolean()),
  version: z.number().int().nonnegative(),
});
export type UpdateLokiResponse = z.infer<typeof UpdateLokiResponseSchema>;

// =============================================================================
// 19–24. Live & Blind Voting
// =============================================================================

// 19. POST /api/rooms/:code/voting/open
export const OpenVotingRequestSchema = z.object({
  blind: z.boolean().optional(),
  resetExistingVotes: z.boolean().optional(),
});
export type OpenVotingRequest = z.infer<typeof OpenVotingRequestSchema>;

// Shared response for 19 (open), 20 (reveal), 22 (reset), 23 (vote), 24 (delete vote)
export const VotingMutationResponseSchema = z.object({
  voting: VotingStateSchema,
  version: z.number().int().nonnegative(),
});
export type VotingMutationResponse = z.infer<typeof VotingMutationResponseSchema>;

// 21. POST /api/rooms/:code/voting/tiebreak
export const TiebreakVotingRequestSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('random'),
  }),
  z.object({
    mode: z.literal('manual'),
    movieId: MovieIdSchema,
  }),
]);
export type TiebreakVotingRequest = z.infer<typeof TiebreakVotingRequestSchema>;

export const VotingTiebreakResponseSchema = z.object({
  voting: VotingStateSchema,
  winnerMovieId: MovieIdSchema,
  candidates: z.array(MovieIdSchema).min(2),
  version: z.number().int().nonnegative(),
});
export type VotingTiebreakResponse = z.infer<typeof VotingTiebreakResponseSchema>;

// 23. PUT /api/rooms/:code/voting/vote
export const CastVoteRequestSchema = z.object({
  movieId: MovieIdSchema,
});
export type CastVoteRequest = z.infer<typeof CastVoteRequestSchema>;

// =============================================================================
// 25–29. Watch Session ("Assistindo Agora" + 3-2-1 PLAY + Playback Beacon)
// =============================================================================

// 25. POST /api/rooms/:code/watch-session/start
export const StartWatchSessionRequestSchema = z.object({
  movieId: MovieIdSchema,
});
export type StartWatchSessionRequest = z.infer<
  typeof StartWatchSessionRequestSchema
>;

// Shared response for 25 (start) & 26 (ready)
export const WatchSessionMutationResponseSchema = z.object({
  watchSession: WatchSessionSchema,
  version: z.number().int().nonnegative(),
});
export type WatchSessionMutationResponse = z.infer<
  typeof WatchSessionMutationResponseSchema
>;

// 26. PUT /api/rooms/:code/watch-session/ready
export const SetWatchReadyRequestSchema = z.object({
  ready: z.boolean(),
});
export type SetWatchReadyRequest = z.infer<typeof SetWatchReadyRequestSchema>;

// 27. POST /api/rooms/:code/watch-session/countdown
export const CountdownWatchSessionRequestSchema = z.object({
  countdownSeconds: z.union([z.literal(3), z.literal(5)]).optional(),
});
export type CountdownWatchSessionRequest = z.infer<
  typeof CountdownWatchSessionRequestSchema
>;

// Shared timed response for 27 (countdown) & 28 (playback)
export const WatchSessionTimedResponseSchema = z.object({
  watchSession: WatchSessionSchema,
  serverTime: z.number().int().nonnegative(),
  version: z.number().int().nonnegative(),
});
export type WatchSessionTimedResponse = z.infer<
  typeof WatchSessionTimedResponseSchema
>;

// 28. POST /api/rooms/:code/watch-session/playback
export const PlaybackWatchSessionRequestSchema = z
  .object({
    action: z.enum(['play', 'pause', 'seek']),
    positionSec: z.number().min(0).optional(),
    reason: z.string().trim().max(120).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.action === 'seek' && data.positionSec === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['positionSec'],
        message: 'positionSec é obrigatório para a ação seek.',
      });
    }
  });
export type PlaybackWatchSessionRequest = z.infer<
  typeof PlaybackWatchSessionRequestSchema
>;

// 29. POST /api/rooms/:code/watch-session/finish
export const FinishWatchSessionRequestSchema = z.object({
  markWatched: z.boolean().optional(),
  promptReviews: z.boolean().optional(),
});
export type FinishWatchSessionRequest = z.infer<
  typeof FinishWatchSessionRequestSchema
>;

export const FinishWatchSessionResponseSchema = z.object({
  watchSession: z.null(),
  version: z.number().int().nonnegative(),
});
export type FinishWatchSessionResponse = z.infer<
  typeof FinishWatchSessionResponseSchema
>;

// =============================================================================
// 30. PATCH /api/rooms/:code/spotlight
// =============================================================================

export const UpdateSpotlightRequestSchema = z.object({
  active: z.boolean(),
  movieId: MovieIdSchema.optional(),
});
export type UpdateSpotlightRequest = z.infer<
  typeof UpdateSpotlightRequestSchema
>;

export const UpdateSpotlightResponseSchema = z.object({
  spotlight: SpotlightStateSchema,
  version: z.number().int().nonnegative(),
});
export type UpdateSpotlightResponse = z.infer<
  typeof UpdateSpotlightResponseSchema
>;

// =============================================================================
// 31–32. Reviews (PUT & DELETE /api/rooms/:code/movies/:id/review)
// =============================================================================

export const UpsertReviewRequestSchema = z.object({
  stars: z.number().int().min(1).max(5),
  comment: z.string().trim().max(200).optional(),
  hasSpoilers: z.boolean().optional(),
});
export type UpsertReviewRequest = z.infer<typeof UpsertReviewRequestSchema>;

export const ReviewMutationResponseSchema = z.object({
  reviews: z.array(ReviewSchema),
  averageRating: z.number().min(1).max(5).nullable(),
  version: z.number().int().nonnegative(),
});
export type ReviewMutationResponse = z.infer<
  typeof ReviewMutationResponseSchema
>;

// =============================================================================
// 33. GET /api/rooms/:code/podium -> PodiumResponseSchema (exported from schemas.ts)
// =============================================================================

export const GetPodiumResponseSchema = PodiumResponseSchema;
export type GetPodiumResponse = z.infer<typeof GetPodiumResponseSchema>;
