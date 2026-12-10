import { z } from 'zod';
import { ErrorCodeSchema } from './api-contracts.js';
import {
  ActivityEventSchema,
  LokiModeSchema,
  MovieIdSchema,
  MovieItemSchema,
  NicknameSchema,
  ParticipantSchema,
  ReactionEmojiSchema,
  ReviewSchema,
  RoomCodeSchema,
  RoomSettingsSchema,
  RoomSnapshotSchema,
  SpotlightStateSchema,
  VotingStateSchema,
  WatchedEntrySchema,
  WatchSessionSchema,
} from './schemas.js';

// =============================================================================
// WebSocket & Security Protocol Constants
// =============================================================================

export const WS_CLOSE_CODES = {
  UNAUTHORIZED: 4001,
  PROTOCOL_ERROR: 4002,
  ROOM_NOT_FOUND: 4004,
} as const;

export const WS_AUTH_TIMEOUT_MS = 5_000;
export const WS_PRESENCE_GRACE_MS = 10_000;
export const WS_HEARTBEAT_INTERVAL_MS = 15_000;

export const WS_REACTION_LIMIT = {
  maxCount: 5,
  windowMs: 3_000,
} as const;

export const HOST_PIN_RATE_LIMIT = {
  maxAttempts: 5,
  windowMs: 60_000,
} as const;

// =============================================================================
// Client -> Server WebSocket Events (6)
// =============================================================================

export const WsRoomSubscribeEventSchema = z.object({
  type: z.literal('room:subscribe'),
  payload: z.object({
    roomCode: RoomCodeSchema,
    token: z.string().min(1),
  }),
});

export const WsTimePingEventSchema = z.object({
  type: z.literal('time:ping'),
  payload: z.object({
    clientSentAt: z.number().int().nonnegative(),
  }),
});

export const WsPresenceHeartbeatEventSchema = z.object({
  type: z.literal('presence:heartbeat'),
  payload: z.object({}),
});

export const WsReactionSendEventSchema = z.object({
  type: z.literal('reaction:send'),
  payload: z.object({
    emoji: ReactionEmojiSchema,
  }),
});

export const WsWatchPauseRequestEventSchema = z.object({
  type: z.literal('watch:pause_request'),
  payload: z.object({
    reason: z.string().trim().max(120).optional(),
  }),
});

export const WsSpotlightUpdateEventSchema = z.object({
  type: z.literal('spotlight:update'),
  payload: z.object({
    active: z.boolean(),
    movieId: MovieIdSchema.optional(),
  }),
});

export const WsClientEventSchema = z.discriminatedUnion('type', [
  WsRoomSubscribeEventSchema,
  WsTimePingEventSchema,
  WsPresenceHeartbeatEventSchema,
  WsReactionSendEventSchema,
  WsWatchPauseRequestEventSchema,
  WsSpotlightUpdateEventSchema,
]);
export type WsClientEvent = z.infer<typeof WsClientEventSchema>;

// =============================================================================
// Server -> Client WebSocket Events (16)
// =============================================================================

export const WsRoomSnapshotEventSchema = z.object({
  type: z.literal('room:snapshot'),
  payload: z.object({
    room: RoomSnapshotSchema,
    serverTime: z.number().int().nonnegative(),
  }),
});

export const WsTimePongEventSchema = z.object({
  type: z.literal('time:pong'),
  payload: z.object({
    clientSentAt: z.number().int().nonnegative(),
    serverTime: z.number().int().nonnegative(),
  }),
});

export const WsPresenceUpdatedEventSchema = z.object({
  type: z.literal('presence:updated'),
  payload: z.object({
    participants: z.array(ParticipantSchema),
  }),
});

export const WsSettingsUpdatedEventSchema = z.object({
  type: z.literal('settings:updated'),
  payload: z.object({
    settings: RoomSettingsSchema,
    version: z.number().int().nonnegative(),
  }),
});

export const WsMoviesUpdatedEventSchema = z.object({
  type: z.literal('movies:updated'),
  payload: z.object({
    movies: z.array(MovieItemSchema),
    version: z.number().int().nonnegative(),
  }),
});

export const WsProgressUpdatedEventSchema = z.object({
  type: z.literal('progress:updated'),
  payload: z.object({
    watched: z.record(z.string(), WatchedEntrySchema),
    lokiMode: LokiModeSchema,
    lokiEpisodes: z.record(z.string(), z.boolean()),
    seenBefore: z.record(z.string(), z.array(z.string())),
    version: z.number().int().nonnegative(),
  }),
});

export const WsVotingUpdatedEventSchema = z.object({
  type: z.literal('voting:updated'),
  payload: z.object({
    voting: VotingStateSchema,
    version: z.number().int().nonnegative(),
  }),
});

export const WsVotingTiebreakDrawEventSchema = z.object({
  type: z.literal('voting:tiebreak_draw'),
  payload: z.object({
    candidates: z.array(MovieIdSchema).min(2),
    winnerMovieId: MovieIdSchema,
    voting: VotingStateSchema,
    version: z.number().int().nonnegative(),
  }),
});

export const WsWatchSessionUpdatedEventSchema = z.object({
  type: z.literal('watch_session:updated'),
  payload: z.object({
    watchSession: WatchSessionSchema.nullable(),
    serverTime: z.number().int().nonnegative(),
    version: z.number().int().nonnegative(),
  }),
});

export const WsWatchSessionPauseRequestedEventSchema = z.object({
  type: z.literal('watch_session:pause_requested'),
  payload: z.object({
    byParticipantId: z.string().min(1),
    byName: NicknameSchema,
    reason: z.string().max(120).optional(),
    at: z.number().int().nonnegative(),
  }),
});

export const WsSpotlightUpdatedEventSchema = z.object({
  type: z.literal('spotlight:updated'),
  payload: z.object({
    spotlight: SpotlightStateSchema,
    version: z.number().int().nonnegative(),
  }),
});

export const WsReviewUpdatedEventSchema = z.object({
  type: z.literal('review:updated'),
  payload: z.object({
    movieId: MovieIdSchema,
    reviews: z.array(ReviewSchema),
    version: z.number().int().nonnegative(),
  }),
});

export const WsReviewPromptEventSchema = z.object({
  type: z.literal('review:prompt'),
  payload: z.object({
    movieId: MovieIdSchema,
    movieTitle: z.string().min(1),
  }),
});

export const WsReactionBurstEventSchema = z.object({
  type: z.literal('reaction:burst'),
  payload: z.object({
    id: z.string().min(1),
    emoji: ReactionEmojiSchema,
    byParticipantId: z.string().min(1),
    byName: NicknameSchema,
    at: z.number().int().nonnegative(),
  }),
});

export const WsActivityAppendedEventSchema = z.object({
  type: z.literal('activity:appended'),
  payload: z.object({
    event: ActivityEventSchema,
  }),
});

export const WsErrorEventSchema = z.object({
  type: z.literal('error'),
  payload: z.object({
    code: ErrorCodeSchema,
    message: z.string().min(1),
  }),
});

export const WsServerEventSchema = z.discriminatedUnion('type', [
  WsRoomSnapshotEventSchema,
  WsTimePongEventSchema,
  WsPresenceUpdatedEventSchema,
  WsSettingsUpdatedEventSchema,
  WsMoviesUpdatedEventSchema,
  WsProgressUpdatedEventSchema,
  WsVotingUpdatedEventSchema,
  WsVotingTiebreakDrawEventSchema,
  WsWatchSessionUpdatedEventSchema,
  WsWatchSessionPauseRequestedEventSchema,
  WsSpotlightUpdatedEventSchema,
  WsReviewUpdatedEventSchema,
  WsReviewPromptEventSchema,
  WsReactionBurstEventSchema,
  WsActivityAppendedEventSchema,
  WsErrorEventSchema,
]);
export type WsServerEvent = z.infer<typeof WsServerEventSchema>;

// =============================================================================
// Safe Frame Parsers (accept raw JSON strings or parsed unknown objects)
// =============================================================================

function decodeRawFrame(raw: unknown): unknown {
  if (typeof raw !== 'string') {
    return raw;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function parseWsClientEvent(
  raw: unknown
): z.SafeParseReturnType<unknown, WsClientEvent> {
  return WsClientEventSchema.safeParse(decodeRawFrame(raw));
}

export function parseWsServerEvent(
  raw: unknown
): z.SafeParseReturnType<unknown, WsServerEvent> {
  return WsServerEventSchema.safeParse(decodeRawFrame(raw));
}
