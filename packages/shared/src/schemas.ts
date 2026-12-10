import { z } from 'zod';
import { POSTER_ICONS, REACTION_EMOJIS } from './catalog.js';

export const HexColorSchema = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Cor hexadecimal inválida.');

const RESERVED_OBJECT_KEYS = new Set([
  'prototype',
  'constructor',
  'toString',
  'valueOf',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  'toLocaleString',
]);

function isSafePosterHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    if (parsed.username || parsed.password) {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (!host || host.startsWith('[')) {
      return false;
    }
    if (/^(?:\d+|0x[0-9a-f]+)$/i.test(host)) {
      return false;
    }
    const labels = host.split('.');
    if (labels.every((lbl) => /^(?:0x[0-9a-f]+|\d+)$/i.test(lbl))) {
      if (labels.length !== 4) return false;
      const octets: number[] = [];
      for (const lbl of labels) {
        if (!/^(?:0|[1-9]\d*)$/.test(lbl)) return false;
        const num = Number(lbl);
        if (!Number.isInteger(num) || num < 0 || num > 255) return false;
        octets.push(num);
      }
      const [a, b] = octets as [number, number, number, number];
      if (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 169 && b === 254) ||
        (a === 192 && b === 168) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 100 && b >= 64 && b <= 127) ||
        a >= 224
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

const INVISIBLE_NICKNAME_CHARS =
  /[\u200B-\u200D\u2060\uFEFF\u3164\uFFA0\u115F\u1160\u17B4\u17B5\u180E]/g;
const DISALLOWED_NICKNAME_CHARS =
  /[\u0000-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069\u061C\u200E\u200F]/;

export const SafeHttpUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .url('URL inválida.')
  .refine(
    isSafePosterHttpUrl,
    'URL deve usar HTTP/HTTPS público válido sem credenciais embutidas.'
  );

export const IsoDateStringSchema = z.string().datetime({ offset: true });

export const RoomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    /^[A-Z0-9](?:[A-Z0-9-]{0,14}[A-Z0-9])$/,
    'Código da sala deve ter entre 2 e 16 caracteres (A-Z, 0-9 e hífens internos).'
  );

export const NicknameSchema = z.preprocess(
  (val) =>
    typeof val === 'string' ? val.replace(INVISIBLE_NICKNAME_CHARS, '').trim() : val,
  z
    .string()
    .min(1, 'Apelido obrigatório.')
    .max(40, 'Apelido deve ter no máximo 40 caracteres.')
    .refine(
      (val) => !DISALLOWED_NICKNAME_CHARS.test(val),
      'Apelido contém caracteres invisíveis ou de controle não permitidos.'
    )
);

export const HostPinSchema = z
  .string()
  .regex(/^\d{4,6}$/, 'O PIN do Host deve conter entre 4 e 6 dígitos numéricos.');

export const MovieIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .refine(
    (id) => id.toLowerCase() !== '__proto__' && !RESERVED_OBJECT_KEYS.has(id),
    'Identificador de filme inválido.'
  );

export const LokiEpisodeIdSchema = z.string().regex(/^T[12]E0[1-6]$/);

export const LokiModeSchema = z.enum(['full', 'short']);
export type LokiMode = z.infer<typeof LokiModeSchema>;

export const VotingStatusSchema = z.enum(['closed', 'open', 'revealed']);
export type VotingStatus = z.infer<typeof VotingStatusSchema>;

export const WatchSessionStatusSchema = z.enum([
  'lobby',
  'counting_down',
  'playing',
  'paused',
]);
export type WatchSessionStatus = z.infer<typeof WatchSessionStatusSchema>;

export const ReactionEmojiSchema = z.enum(REACTION_EMOJIS);

export const PosterIconSchema = z.enum(POSTER_ICONS);

export const MediaTypeSchema = z.enum(['movie', 'tv']);
export type MediaType = z.infer<typeof MediaTypeSchema>;

export const PosterPaletteSchema = z.object({
  from: HexColorSchema,
  via: HexColorSchema,
  to: HexColorSchema,
  accent: HexColorSchema,
});
export type PosterPalette = z.infer<typeof PosterPaletteSchema>;

export const MovieItemSchema = z.object({
  id: MovieIdSchema,
  order: z.string().min(1).max(8),
  title: z.string().trim().min(1).max(140),
  shortTitle: z.string().trim().min(1).max(60),
  year: z.string().trim().min(4).max(16),
  minutes: z.number().int().min(1).max(10000),
  shortMinutes: z.number().int().min(1).max(10000).optional(),
  isLoki: z.boolean().optional(),
  isCustom: z.boolean().default(false),
  universe: z.string().trim().min(1).max(40),
  description: z.string().trim().max(500).default(''),
  posterUrl: SafeHttpUrlSchema.nullable().default(null),
  tmdbId: z.number().int().positive().nullable().optional(),
  mediaType: MediaTypeSchema.optional(),
  palette: PosterPaletteSchema,
  icon: PosterIconSchema.default('custom'),
});
export type MovieItem = z.infer<typeof MovieItemSchema>;

export const CustomMovieInputSchema = z.object({
  title: z.string().trim().min(1).max(140),
  shortTitle: z.string().trim().min(1).max(60).optional(),
  year: z.union([
    z.string().trim().min(4).max(16),
    z
      .number()
      .int()
      .min(1900)
      .max(2100)
      .transform((yearNum) => String(yearNum)),
  ]),
  minutes: z.number().int().min(1).max(2000),
  universe: z.string().trim().min(1).max(40),
  description: z.string().trim().max(500).optional(),
  posterUrl: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
    SafeHttpUrlSchema.nullable().optional()
  ),
  icon: PosterIconSchema.optional(),
  tmdbId: z.number().int().positive().nullable().optional(),
  mediaType: MediaTypeSchema.optional(),
});
export type CustomMovieInput = z.infer<typeof CustomMovieInputSchema>;

export const LokiEpisodeSchema = z.object({
  id: LokiEpisodeIdSchema,
  season: z.union([z.literal(1), z.literal(2)]),
  episode: z.number().int().min(1).max(6),
  title: z.string().min(1),
  label: z.string().min(1),
  minutes: z.number().int().min(1).max(120),
  isKey: z.boolean(),
});
export type LokiEpisode = z.infer<typeof LokiEpisodeSchema>;

export const ParticipantSchema = z.object({
  id: z.string().min(1).max(64),
  nickname: NicknameSchema,
  avatarColor: HexColorSchema,
  isHost: z.boolean(),
  online: z.boolean(),
  lastSeenAt: z.number().int().nonnegative(),
});
export type Participant = z.infer<typeof ParticipantSchema>;

export const RoomSettingsSchema = z.object({
  title: z.string().trim().min(1).max(80),
  lockProgress: z.boolean(),
  blindVoting: z.boolean(),
  targetDate: IsoDateStringSchema,
});
export type RoomSettings = z.infer<typeof RoomSettingsSchema>;

export const WatchedEntrySchema = z.object({
  byParticipantId: z.string().min(1),
  byName: z.string().min(1),
  at: z.number().int().nonnegative(),
});
export type WatchedEntry = z.infer<typeof WatchedEntrySchema>;

export const VoteTallyItemSchema = z.object({
  movieId: MovieIdSchema,
  count: z.number().int().nonnegative(),
  voterIds: z.array(z.string()),
  voterNames: z.array(z.string()),
});
export type VoteTallyItem = z.infer<typeof VoteTallyItemSchema>;

export const VotingStateSchema = z
  .object({
    status: VotingStatusSchema,
    blind: z.boolean(),
    totalVotes: z.number().int().nonnegative(),
    votedParticipantIds: z.array(z.string()),
    votedParticipantNames: z.array(z.string()),
    myVotedMovieId: MovieIdSchema.nullable(),
    winnerMovieId: MovieIdSchema.nullable(),
    tiedMovieIds: z.array(MovieIdSchema),
    tallies: z.array(VoteTallyItemSchema).optional(),
  })
  .superRefine((state, ctx) => {
    if (state.status === 'open' && state.blind && state.tallies !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['tallies'],
        message:
          'tallies não pode ser exposto enquanto uma votação secreta estiver aberta.',
      });
    }
  });
export type VotingState = z.infer<typeof VotingStateSchema>;

export const WatchSessionSchema = z.object({
  movieId: MovieIdSchema,
  status: WatchSessionStatusSchema,
  startedByParticipantId: z.string().min(1),
  startedAt: z.number().int().nonnegative(),
  readyParticipantIds: z.array(z.string()),
  countdownSeconds: z.union([z.literal(3), z.literal(5)]).nullable(),
  countdownTargetMs: z.number().int().nonnegative().nullable(),
  anchorPositionSec: z.number().min(0),
  anchorServerMs: z.number().int().nonnegative(),
  pausedByName: z.string().nullable(),
  pauseReason: z.string().max(120).nullable(),
  updatedAt: z.number().int().nonnegative(),
});
export type WatchSession = z.infer<typeof WatchSessionSchema>;

export const SpotlightStateSchema = z.object({
  active: z.boolean(),
  movieId: MovieIdSchema.nullable(),
  hostParticipantId: z.string().nullable(),
  updatedAt: z.number().int().nonnegative(),
});
export type SpotlightState = z.infer<typeof SpotlightStateSchema>;

export const ReviewSchema = z.object({
  movieId: MovieIdSchema,
  participantId: z.string().min(1),
  participantName: NicknameSchema,
  stars: z.number().int().min(1).max(5),
  comment: z.string().trim().max(200),
  hasSpoilers: z.boolean(),
  updatedAt: z.number().int().nonnegative(),
});
export type Review = z.infer<typeof ReviewSchema>;

export const PodiumMovieSchema = z.object({
  movieId: MovieIdSchema,
  title: z.string(),
  shortTitle: z.string(),
  universe: z.string(),
  posterUrl: SafeHttpUrlSchema.nullable(),
  averageRating: z.number().min(1).max(5),
  reviewCount: z.number().int().positive(),
  ratingStdDev: z.number().min(0),
});
export type PodiumMovie = z.infer<typeof PodiumMovieSchema>;

export const UniverseAverageSchema = z.object({
  universe: z.string(),
  averageRating: z.number().min(1).max(5),
  reviewCount: z.number().int().positive(),
  movieCount: z.number().int().positive(),
});
export type UniverseAverage = z.infer<typeof UniverseAverageSchema>;

export const PodiumCriticAwardSchema = z.object({
  participantId: z.string(),
  participantName: z.string(),
  reviewCount: z.number().int().positive(),
  averageGiven: z.number().min(1).max(5),
});
export type PodiumCriticAward = z.infer<typeof PodiumCriticAwardSchema>;

export const PodiumAwardsSchema = z.object({
  favoriteUniverse: UniverseAverageSchema.nullable(),
  mostActiveCritic: PodiumCriticAwardSchema.nullable(),
  mostDivisiveMovie: PodiumMovieSchema.nullable(),
});
export type PodiumAwards = z.infer<typeof PodiumAwardsSchema>;

export const PodiumResponseSchema = z.object({
  rankedMovies: z.array(PodiumMovieSchema),
  universeAverages: z.array(UniverseAverageSchema),
  awards: PodiumAwardsSchema,
});
export type PodiumResponse = z.infer<typeof PodiumResponseSchema>;

export const ActivityEventTypeSchema = z.enum([
  'room_created',
  'participant_joined',
  'host_authenticated',
  'settings_updated',
  'movie_added',
  'movie_removed',
  'movie_watched',
  'movie_unwatched',
  'loki_updated',
  'voting_opened',
  'vote_cast',
  'voting_revealed',
  'voting_tiebreak',
  'voting_reset',
  'watch_session_started',
  'watch_session_countdown',
  'watch_session_playback',
  'watch_session_finished',
  'review_saved',
  'backup_imported',
]);
export type ActivityEventType = z.infer<typeof ActivityEventTypeSchema>;

export const ActivityEventSchema = z.object({
  id: z.string().min(1),
  type: ActivityEventTypeSchema,
  actorName: z.string().min(1),
  summary: z.string().min(1).max(240),
  movieId: MovieIdSchema.nullable().optional(),
  createdAt: z.number().int().nonnegative(),
});
export type ActivityEvent = z.infer<typeof ActivityEventSchema>;

export const RoomSnapshotSchema = z.object({
  code: RoomCodeSchema,
  version: z.number().int().nonnegative(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  settings: RoomSettingsSchema,
  lokiMode: LokiModeSchema,
  lokiEpisodes: z.record(z.string(), z.boolean()),
  movies: z.array(MovieItemSchema),
  watched: z.record(z.string(), WatchedEntrySchema),
  seenBefore: z.record(z.string(), z.array(z.string())),
  voting: VotingStateSchema,
  watchSession: WatchSessionSchema.nullable(),
  spotlight: SpotlightStateSchema,
  reviews: z.record(z.string(), z.array(ReviewSchema)),
  participants: z.array(ParticipantSchema),
  activity: z.array(ActivityEventSchema),
});
export type RoomSnapshot = z.infer<typeof RoomSnapshotSchema>;

export const RoomBackupReviewSchema = z
  .object({
    participantId: z.string().min(1).max(64).optional(),
    participantName: NicknameSchema,
    stars: z.number().int().min(1).max(5),
    comment: z.string().trim().max(200),
    hasSpoilers: z.boolean().default(false),
    updatedAt: z.number().int().nonnegative(),
  })
  .strict();
export type RoomBackupReview = z.infer<typeof RoomBackupReviewSchema>;

export const RoomBackupPayloadSchema = z
  .object({
    schemaVersion: z.literal(1),
    exportedAt: IsoDateStringSchema,
    roomCode: RoomCodeSchema,
    settings: RoomSettingsSchema.strict(),
    lokiMode: LokiModeSchema,
    lokiEpisodes: z.record(z.string().min(1).max(32), z.boolean()),
    movies: z.array(MovieItemSchema).min(1).max(100),
    watched: z.record(MovieIdSchema, WatchedEntrySchema.strict()),
    reviews: z.record(MovieIdSchema, z.array(RoomBackupReviewSchema).max(100)),
  })
  .strict()
  .superRefine((payload, ctx) => {
    const seenMovieIds = new Set<string>();
    for (const movie of payload.movies) {
      if (seenMovieIds.has(movie.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['movies'],
          message: 'IDs de filmes duplicados no backup.',
        });
        break;
      }
      seenMovieIds.add(movie.id);
    }
    if (Object.keys(payload.lokiEpisodes).length > 50) {
      ctx.addIssue({
        code: 'custom',
        path: ['lokiEpisodes'],
        message: 'Número excessivo de episódios de Loki no backup.',
      });
    }
    if (Object.keys(payload.watched).length > 200) {
      ctx.addIssue({
        code: 'custom',
        path: ['watched'],
        message: 'Número excessivo de itens assistidos no backup.',
      });
    }
    const reviewMovieKeys = Object.keys(payload.reviews);
    if (reviewMovieKeys.length > 200) {
      ctx.addIssue({
        code: 'custom',
        path: ['reviews'],
        message: 'Número excessivo de títulos com avaliações no backup.',
      });
    }
    let totalReviews = 0;
    for (const movieId of reviewMovieKeys) {
      const list = Object.hasOwn(payload.reviews, movieId) ? payload.reviews[movieId] : undefined;
      if (list) totalReviews += list.length;
      if (totalReviews > 500) {
        ctx.addIssue({
          code: 'custom',
          path: ['reviews'],
          message: 'Total de avaliações no backup excede o limite permitido (500).',
        });
        break;
      }
    }
  });
export type RoomBackupPayload = z.infer<typeof RoomBackupPayloadSchema>;

/**
 * Produces a strictly sanitized, secret-free RoomBackupPayload suitable for JSON export.
 * Explicitly whitelists allowed fields so secrets (hostPin, hostPinHash, token) can never leak.
 */
export function sanitizeRoomForExport(
  room: RoomSnapshot,
  exportedAt: string = new Date().toISOString()
): RoomBackupPayload {
  const sanitizedLokiEpisodes: Record<string, boolean> = {};
  for (const [episodeId, isWatched] of Object.entries(room.lokiEpisodes)) {
    sanitizedLokiEpisodes[episodeId] = Boolean(isWatched);
  }

  const sanitizedWatched: Record<string, WatchedEntry> = {};
  for (const [movieId, entry] of Object.entries(room.watched)) {
    sanitizedWatched[movieId] = {
      byParticipantId: entry.byParticipantId,
      byName: entry.byName,
      at: entry.at,
    };
  }

  const sanitizedReviews: Record<string, RoomBackupReview[]> = {};
  for (const [movieId, list] of Object.entries(room.reviews)) {
    sanitizedReviews[movieId] = list.map((review) => ({
      participantId: review.participantId,
      participantName: review.participantName,
      stars: review.stars,
      comment: review.comment,
      hasSpoilers: review.hasSpoilers,
      updatedAt: review.updatedAt,
    }));
  }

  const sanitizedMovies = room.movies.map((movie) => ({
    id: movie.id,
    order: movie.order,
    title: movie.title,
    shortTitle: movie.shortTitle,
    year: movie.year,
    minutes: movie.minutes,
    ...(movie.shortMinutes !== undefined ? { shortMinutes: movie.shortMinutes } : {}),
    ...(movie.isLoki !== undefined ? { isLoki: movie.isLoki } : {}),
    isCustom: movie.isCustom,
    universe: movie.universe,
    description: movie.description,
    posterUrl: movie.posterUrl,
    ...(movie.tmdbId !== undefined ? { tmdbId: movie.tmdbId } : {}),
    ...(movie.mediaType !== undefined ? { mediaType: movie.mediaType } : {}),
    palette: {
      from: movie.palette.from,
      via: movie.palette.via,
      to: movie.palette.to,
      accent: movie.palette.accent,
    },
    icon: movie.icon,
  }));

  return RoomBackupPayloadSchema.parse({
    schemaVersion: 1,
    exportedAt,
    roomCode: room.code,
    settings: {
      title: room.settings.title,
      lockProgress: room.settings.lockProgress,
      blindVoting: room.settings.blindVoting,
      targetDate: room.settings.targetDate,
    },
    lokiMode: room.lokiMode,
    lokiEpisodes: sanitizedLokiEpisodes,
    movies: sanitizedMovies,
    watched: sanitizedWatched,
    reviews: sanitizedReviews,
  });
}
