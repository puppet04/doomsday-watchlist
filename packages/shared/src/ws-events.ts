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

export const STREAM_MAX_VIEWERS = 6;
export const STREAM_QUALITIES = ['720p30', '1080p30'] as const;
export const StreamQualitySchema = z.enum(STREAM_QUALITIES);
export type StreamQuality = z.infer<typeof StreamQualitySchema>;

export const StreamStateSchema = z.object({
  active: z.boolean(),
  streamId: z.string().min(1).max(128).nullable(),
  hostParticipantId: z.string().min(1).max(128).nullable(),
  hostName: NicknameSchema.nullable(),
  quality: StreamQualitySchema,
  hasAudio: z.boolean(),
  viewerCount: z.number().int().min(0),
  maxViewers: z.number().int().positive(),
  startedAt: z.number().int().nonnegative().nullable(),
});
export type StreamState = z.infer<typeof StreamStateSchema>;

export const StreamIceCandidateSchema = z.object({
  candidate: z.string().max(2048),
  sdpMid: z.string().max(128).nullable().optional(),
  sdpMLineIndex: z.number().int().min(0).max(64).nullable().optional(),
});

export const StreamSignalPayloadSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('offer'),
    sdp: z.string().min(1).max(32_000),
  }),
  z.object({
    kind: z.literal('answer'),
    sdp: z.string().min(1).max(32_000),
  }),
  z.object({
    kind: z.literal('ice'),
    candidate: StreamIceCandidateSchema,
  }),
]);
export type StreamSignalPayload = z.infer<typeof StreamSignalPayloadSchema>;

// =============================================================================
// Client -> Server WebSocket Events (11)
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

export const WsStreamStartEventSchema = z.object({
  type: z.literal('stream:start'),
  payload: z.object({
    quality: StreamQualitySchema,
    hasAudio: z.boolean(),
  }),
});

export const WsStreamStopEventSchema = z.object({
  type: z.literal('stream:stop'),
  payload: z.object({}),
});

export const WsStreamJoinEventSchema = z.object({
  type: z.literal('stream:join'),
  payload: z.object({}),
});

export const WsStreamLeaveEventSchema = z.object({
  type: z.literal('stream:leave'),
  payload: z.object({}),
});

export const WsStreamSignalEventSchema = z.object({
  type: z.literal('stream:signal'),
  payload: z.object({
    targetParticipantId: z.string().min(1).max(128),
    streamId: z.string().min(1).max(128),
    signal: StreamSignalPayloadSchema,
  }),
});

export const WsClientEventSchema = z.discriminatedUnion('type', [
  WsRoomSubscribeEventSchema,
  WsTimePingEventSchema,
  WsPresenceHeartbeatEventSchema,
  WsReactionSendEventSchema,
  WsWatchPauseRequestEventSchema,
  WsSpotlightUpdateEventSchema,
  WsStreamStartEventSchema,
  WsStreamStopEventSchema,
  WsStreamJoinEventSchema,
  WsStreamLeaveEventSchema,
  WsStreamSignalEventSchema,
]);
export type WsClientEvent = z.infer<typeof WsClientEventSchema>;

// =============================================================================
// Server -> Client WebSocket Events (20)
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

export const WsStreamStateEventSchema = z.object({
  type: z.literal('stream:state'),
  payload: z.object({
    stream: StreamStateSchema,
  }),
});

export const WsStreamViewerJoinedEventSchema = z.object({
  type: z.literal('stream:viewer_joined'),
  payload: z.object({
    streamId: z.string().min(1).max(128),
    viewerId: z.string().min(1).max(128),
    viewerName: NicknameSchema,
  }),
});

export const WsStreamViewerLeftEventSchema = z.object({
  type: z.literal('stream:viewer_left'),
  payload: z.object({
    streamId: z.string().min(1).max(128),
    viewerId: z.string().min(1).max(128),
  }),
});

export const WsStreamSignalServerEventSchema = z.object({
  type: z.literal('stream:signal'),
  payload: z.object({
    fromParticipantId: z.string().min(1).max(128),
    streamId: z.string().min(1).max(128),
    signal: StreamSignalPayloadSchema,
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
  WsStreamStateEventSchema,
  WsStreamViewerJoinedEventSchema,
  WsStreamViewerLeftEventSchema,
  WsStreamSignalServerEventSchema,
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
