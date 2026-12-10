import { describe, expect, it } from 'vitest';
import {
  AddMovieRequestSchema,
  AddMovieResponseSchema,
  CastVoteRequestSchema,
  CountdownWatchSessionRequestSchema,
  createErrorEnvelope,
  CreateRoomRequestSchema,
  CreateRoomResponseSchema,
  DeleteMovieResponseSchema,
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  ERROR_MESSAGES_PT_BR,
  ErrorEnvelopeSchema,
  FinishWatchSessionRequestSchema,
  FinishWatchSessionResponseSchema,
  GetPodiumResponseSchema,
  GetRoomResponseSchema,
  HealthResponseSchema,
  HostAuthRequestSchema,
  HostAuthResponseSchema,
  HostLeaveResponseSchema,
  ImportRoomRequestSchema,
  ImportRoomResponseSchema,
  JoinRoomRequestSchema,
  JoinRoomResponseSchema,
  OpenVotingRequestSchema,
  PlaybackWatchSessionRequestSchema,
  ReviewMutationResponseSchema,
  RoomExistsResponseSchema,
  SetSeenBeforeRequestSchema,
  SetSeenBeforeResponseSchema,
  SetWatchedRequestSchema,
  SetWatchedResponseSchema,
  SetWatchReadyRequestSchema,
  StartWatchSessionRequestSchema,
  TiebreakVotingRequestSchema,
  TmdbSearchQuerySchema,
  TmdbSearchResponseSchema,
  UpdateLokiRequestSchema,
  UpdateLokiResponseSchema,
  UpdateMeRequestSchema,
  UpdateMeResponseSchema,
  UpdateSettingsRequestSchema,
  UpdateSettingsResponseSchema,
  UpdateSpotlightRequestSchema,
  UpdateSpotlightResponseSchema,
  UpsertReviewRequestSchema,
  VotingMutationResponseSchema,
  VotingTiebreakResponseSchema,
  WatchSessionMutationResponseSchema,
  WatchSessionTimedResponseSchema,
} from '../src/api-contracts.js';
import { DEFAULT_TARGET_DATE, DOOMSDAY_CATALOG } from '../src/catalog.js';
import {
  CustomMovieInputSchema,
  HostPinSchema,
  MovieIdSchema,
  NicknameSchema,
  RoomBackupPayloadSchema,
  RoomCodeSchema,
  SafeHttpUrlSchema,
  sanitizeRoomForExport,
  VotingStateSchema,
  type RoomSnapshot,
} from '../src/schemas.js';
import {
  HOST_PIN_RATE_LIMIT,
  parseWsClientEvent,
  parseWsServerEvent,
  WS_AUTH_TIMEOUT_MS,
  WS_CLOSE_CODES,
  WS_HEARTBEAT_INTERVAL_MS,
  WS_PRESENCE_GRACE_MS,
  WS_REACTION_LIMIT,
  WsClientEventSchema,
  WsServerEventSchema,
} from '../src/ws-events.js';

function createSampleRoomSnapshot(): RoomSnapshot {
  const now = 1_765_000_000_000;
  return {
    code: 'DOOM-616',
    version: 7,
    createdAt: now - 10_000,
    updatedAt: now,
    settings: {
      title: 'Maratona Doomsday',
      lockProgress: false,
      blindVoting: false,
      targetDate: DEFAULT_TARGET_DATE,
    },
    lokiMode: 'full',
    lokiEpisodes: { T1E01: true, T1E06: false },
    movies: [...DOOMSDAY_CATALOG],
    watched: {
      '1': { byParticipantId: 'p-host', byName: 'Victor', at: now - 5_000 },
    },
    seenBefore: {
      '1': ['p-host'],
    },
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
      updatedAt: now,
    },
    reviews: {
      '1': [
        {
          movieId: '1',
          participantId: 'p-host',
          participantName: 'Victor',
          stars: 5,
          comment: 'Clássico absoluto!',
          hasSpoilers: false,
          updatedAt: now - 1_000,
        },
      ],
    },
    participants: [
      {
        id: 'p-host',
        nickname: 'Victor',
        avatarColor: '#00e676',
        isHost: true,
        online: true,
        lastSeenAt: now,
      },
    ],
    activity: [
      {
        id: 'evt-1',
        type: 'room_created',
        actorName: 'Victor',
        summary: 'Victor criou a sala DOOM-616',
        movieId: null,
        createdAt: now - 10_000,
      },
    ],
  };
}

describe('Canonical ErrorCode catalog & ErrorEnvelope', () => {
  it('maps all 16 canonical ErrorCodes to pt-BR messages and valid HTTP statuses', () => {
    expect(ERROR_CODES).toHaveLength(16);
    expect(new Set(ERROR_CODES).size).toBe(16);

    for (const code of ERROR_CODES) {
      expect(ERROR_MESSAGES_PT_BR[code]).toBeTruthy();
      expect(ERROR_MESSAGES_PT_BR[code].length).toBeGreaterThan(10);
      expect(ERROR_HTTP_STATUS[code]).toBeGreaterThanOrEqual(400);
      expect(ERROR_HTTP_STATUS[code]).toBeLessThan(600);

      const envelope = createErrorEnvelope(code);
      expect(ErrorEnvelopeSchema.parse(envelope)).toEqual({
        error: {
          code,
          message: ERROR_MESSAGES_PT_BR[code],
        },
      });
    }

    const custom = createErrorEnvelope('VALIDATION_ERROR', 'Campo obrigatório', {
      field: 'hostPin',
    });
    expect(ErrorEnvelopeSchema.parse(custom)).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Campo obrigatório',
        details: { field: 'hostPin' },
      },
    });
  });
});

describe('HealthResponseSchema persistence states', () => {
  it('validates local SQLite, Render ephemeral SQLite, and Turso cloud modes', () => {
    const localSqlite = HealthResponseSchema.parse({
      status: 'ok',
      serverTime: 1_765_000_000_000,
      dbMode: 'sqlite',
      persistent: true,
      ephemeralWarning: false,
      tmdbEnabled: false,
    });
    expect(localSqlite.persistent).toBe(true);
    expect(localSqlite.ephemeralWarning).toBe(false);

    const renderEphemeral = HealthResponseSchema.parse({
      status: 'ok',
      serverTime: 1_765_000_000_000,
      dbMode: 'sqlite',
      persistent: false,
      ephemeralWarning: true,
      tmdbEnabled: false,
    });
    expect(renderEphemeral.persistent).toBe(false);
    expect(renderEphemeral.ephemeralWarning).toBe(true);

    const tursoCloud = HealthResponseSchema.parse({
      status: 'ok',
      serverTime: 1_765_000_000_000,
      dbMode: 'turso',
      persistent: true,
      ephemeralWarning: false,
      tmdbEnabled: true,
    });
    expect(tursoCloud.dbMode).toBe('turso');
    expect(tursoCloud.persistent).toBe(true);
    expect(tursoCloud.ephemeralWarning).toBe(false);

    expect(
      HealthResponseSchema.safeParse({
        status: 'ok',
        serverTime: 100,
        dbMode: 'postgres',
        persistent: true,
        ephemeralWarning: false,
        tmdbEnabled: false,
      }).success
    ).toBe(false);
  });
});

describe('Core field schemas & security invariants', () => {
  it('validates RoomCodeSchema boundaries and normalization', () => {
    expect(RoomCodeSchema.parse('  doom-616  ')).toBe('DOOM-616');
    expect(RoomCodeSchema.parse('AB')).toBe('AB');
    expect(RoomCodeSchema.parse('A12345678901234B')).toBe('A12345678901234B');

    for (const invalid of [
      '',
      'A',
      '-DOOM',
      'DOOM-',
      '---',
      'ABCDEFGHIJKLMNOPQ',
      'DOOM 616',
      'DOOM_616',
    ]) {
      expect(RoomCodeSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it('validates HostPinSchema (4-6 numeric digits only)', () => {
    expect(HostPinSchema.parse('1234')).toBe('1234');
    expect(HostPinSchema.parse('12345')).toBe('12345');
    expect(HostPinSchema.parse('000999')).toBe('000999');

    for (const invalid of ['', '123', '1234567', '12ab', '1234 ', ' 1234']) {
      expect(HostPinSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it('blocks XSS/non-HTTP URLs in SafeHttpUrlSchema & CustomMovieInputSchema and normalizes empty posterUrl', () => {
    expect(
      SafeHttpUrlSchema.safeParse('https://image.tmdb.org/t/p/w500/abc.jpg')
        .success
    ).toBe(true);
    expect(
      SafeHttpUrlSchema.safeParse('http://localhost:3000/poster.jpg').success
    ).toBe(true);

    for (const dangerous of [
      'javascript:alert(1)',
      'JAVASCRIPT:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'data:image/svg+xml,<svg onload=alert(1)>',
      'ftp://example.com/poster.jpg',
      'file:///etc/passwd',
      'not-a-url',
    ]) {
      expect(SafeHttpUrlSchema.safeParse(dangerous).success).toBe(false);
      expect(
        CustomMovieInputSchema.safeParse({
          title: 'Extra',
          year: '2025',
          minutes: 120,
          universe: 'Terra-616',
          posterUrl: dangerous,
        }).success
      ).toBe(false);
    }

    const parsed = CustomMovieInputSchema.parse({
      title: '  Guerras Secretas  ',
      year: 2027,
      minutes: 165,
      universe: 'Multiverso / AVT',
      posterUrl: '   ',
    });
    expect(parsed.title).toBe('Guerras Secretas');
    expect(parsed.year).toBe('2027');
    expect(parsed.posterUrl).toBeNull();
  });

  it('enforces blind-voting invariant in VotingStateSchema', () => {
    const baseVoting = {
      status: 'open' as const,
      blind: true,
      totalVotes: 2,
      votedParticipantIds: ['p1', 'p2'],
      votedParticipantNames: ['Ana', 'Beto'],
      myVotedMovieId: '3',
      winnerMovieId: null,
      tiedMovieIds: [],
    };

    // Valid: blind open voting omits tallies
    expect(VotingStateSchema.safeParse(baseVoting).success).toBe(true);

    // Invalid: blind open voting MUST NOT expose tallies (even empty array)
    expect(
      VotingStateSchema.safeParse({
        ...baseVoting,
        tallies: [],
      }).success
    ).toBe(false);

    expect(
      VotingStateSchema.safeParse({
        ...baseVoting,
        tallies: [
          {
            movieId: '3',
            count: 2,
            voterIds: ['p1', 'p2'],
            voterNames: ['Ana', 'Beto'],
          },
        ],
      }).success
    ).toBe(false);

    // Valid: tallies allowed when not blind OR once revealed
    expect(
      VotingStateSchema.safeParse({
        ...baseVoting,
        blind: false,
        tallies: [],
      }).success
    ).toBe(true);

    expect(
      VotingStateSchema.safeParse({
        ...baseVoting,
        status: 'revealed',
        blind: true,
        tallies: [
          {
            movieId: '3',
            count: 2,
            voterIds: ['p1', 'p2'],
            voterNames: ['Ana', 'Beto'],
          },
        ],
      }).success
    ).toBe(true);
  });

  it('strictly rejects secrets in RoomBackupPayloadSchema and strips them in sanitizeRoomForExport', () => {
    const sampleRoom = createSampleRoomSnapshot();
    const pollutedRoom = {
      ...sampleRoom,
      hostPin: '1234',
      hostPinHash: 'scrypt$secret',
      token: 'hmac-secret-token',
    } as unknown as RoomSnapshot;

    const exported = sanitizeRoomForExport(
      pollutedRoom,
      '2026-12-09T20:00:00.000Z'
    );
    expect(RoomBackupPayloadSchema.safeParse(exported).success).toBe(true);
    expect('hostPin' in exported).toBe(false);
    expect('hostPinHash' in exported).toBe(false);
    expect('token' in exported).toBe(false);

    // Strict schema must reject backups containing secrets or extra fields
    expect(
      RoomBackupPayloadSchema.safeParse({ ...exported, hostPin: '1234' }).success
    ).toBe(false);
    expect(
      RoomBackupPayloadSchema.safeParse({
        ...exported,
        hostPinHash: 'scrypt$abc',
      }).success
    ).toBe(false);
    expect(
      RoomBackupPayloadSchema.safeParse({ ...exported, token: 'abc' }).success
    ).toBe(false);
    expect(
      RoomBackupPayloadSchema.safeParse({
        ...exported,
        settings: { ...exported.settings, hostPinHash: 'leaked' },
      }).success
    ).toBe(false);
  });
});

describe('REST endpoint DTO contracts', () => {
  it('validates representative payloads across REST endpoints and refinement rules', () => {
    const room = createSampleRoomSnapshot();
    const participant = room.participants[0];

    expect(
      TmdbSearchQuerySchema.parse({ q: '  Vingadores  ' }).q
    ).toBe('Vingadores');
    expect(
      TmdbSearchResponseSchema.parse({
        results: [
          {
            tmdbId: 299534,
            title: 'Vingadores: Ultimato',
            year: '2019',
            posterUrl:
              'https://image.tmdb.org/t/p/w500/q6725aR8Zs4IwGMXzZT8aC8lh41.jpg',
            overview: 'Final épico.',
            mediaType: 'movie',
          },
        ],
      }).results
    ).toHaveLength(1);

    expect(
      CreateRoomRequestSchema.parse({
        code: 'doom-616',
        nickname: 'Victor',
        hostPin: '1234',
      }).code
    ).toBe('DOOM-616');
    expect(
      CreateRoomResponseSchema.safeParse({ room, participant, token: 'tok' })
        .success
    ).toBe(true);
    expect(
      RoomExistsResponseSchema.safeParse({
        exists: true,
        title: 'Maratona',
        onlineCount: 3,
      }).success
    ).toBe(true);
    expect(
      JoinRoomRequestSchema.safeParse({ nickname: 'Ana' }).success
    ).toBe(true);
    expect(
      JoinRoomResponseSchema.safeParse({ room, participant, token: 'tok' })
        .success
    ).toBe(true);
    expect(
      GetRoomResponseSchema.safeParse({ room, serverTime: 1234 }).success
    ).toBe(true);

    // At-least-one-field refinements
    expect(UpdateMeRequestSchema.safeParse({}).success).toBe(false);
    expect(UpdateMeRequestSchema.safeParse({ nickname: 'Reed' }).success).toBe(
      true
    );
    expect(UpdateMeResponseSchema.safeParse({ participant }).success).toBe(true);

    expect(UpdateSettingsRequestSchema.safeParse({}).success).toBe(false);
    expect(
      UpdateSettingsRequestSchema.safeParse({ blindVoting: true }).success
    ).toBe(true);
    expect(
      UpdateSettingsResponseSchema.safeParse({
        settings: room.settings,
        version: 2,
      }).success
    ).toBe(true);

    expect(UpdateLokiRequestSchema.safeParse({}).success).toBe(false);
    expect(
      UpdateLokiRequestSchema.safeParse({
        episodeToggle: { id: 'T2E06', watched: true },
      }).success
    ).toBe(true);
    expect(
      UpdateLokiResponseSchema.safeParse({
        lokiMode: 'short',
        lokiEpisodes: { T2E06: true },
        version: 3,
      }).success
    ).toBe(true);

    expect(HostAuthRequestSchema.safeParse({ pin: '1234' }).success).toBe(true);
    expect(HostAuthResponseSchema.safeParse({ isHost: true }).success).toBe(true);
    expect(HostLeaveResponseSchema.safeParse({ isHost: false }).success).toBe(
      true
    );

    const backup = sanitizeRoomForExport(room);
    expect(ImportRoomRequestSchema.safeParse({ backup }).success).toBe(true);
    expect(
      ImportRoomResponseSchema.safeParse({ room, version: 8 }).success
    ).toBe(true);

    expect(
      AddMovieRequestSchema.safeParse({
        title: 'Guerras Secretas',
        year: '2027',
        minutes: 160,
        universe: 'Terra-616',
      }).success
    ).toBe(true);
    expect(
      AddMovieResponseSchema.safeParse({ movie: DOOMSDAY_CATALOG[0], version: 9 })
        .success
    ).toBe(true);
    expect(
      DeleteMovieResponseSchema.safeParse({
        removedMovieId: 'custom-1',
        version: 10,
      }).success
    ).toBe(true);

    expect(SetWatchedRequestSchema.safeParse({ watched: true }).success).toBe(
      true
    );
    expect(
      SetWatchedResponseSchema.safeParse({ watched: room.watched, version: 11 })
        .success
    ).toBe(true);
    expect(SetSeenBeforeRequestSchema.safeParse({ seen: true }).success).toBe(
      true
    );
    expect(
      SetSeenBeforeResponseSchema.safeParse({
        seenBefore: room.seenBefore,
        version: 12,
      }).success
    ).toBe(true);

    // Voting endpoints
    expect(OpenVotingRequestSchema.safeParse({}).success).toBe(true);
    expect(CastVoteRequestSchema.safeParse({ movieId: '3' }).success).toBe(true);
    expect(
      VotingMutationResponseSchema.safeParse({
        voting: room.voting,
        version: 13,
      }).success
    ).toBe(true);
    expect(
      TiebreakVotingRequestSchema.safeParse({ mode: 'random' }).success
    ).toBe(true);
    expect(
      TiebreakVotingRequestSchema.safeParse({ mode: 'manual' }).success
    ).toBe(false);
    expect(
      TiebreakVotingRequestSchema.safeParse({ mode: 'manual', movieId: '3' })
        .success
    ).toBe(true);
    expect(
      VotingTiebreakResponseSchema.safeParse({
        voting: room.voting,
        winnerMovieId: '3',
        candidates: ['3', '4'],
        version: 14,
      }).success
    ).toBe(true);

    // Watch session endpoints
    const watchSession = {
      movieId: '3',
      status: 'playing' as const,
      startedByParticipantId: 'p-host',
      startedAt: 1000,
      readyParticipantIds: ['p-host'],
      countdownSeconds: 3 as const,
      countdownTargetMs: 4000,
      anchorPositionSec: 0,
      anchorServerMs: 4000,
      pausedByName: null,
      pauseReason: null,
      updatedAt: 4000,
    };
    expect(
      StartWatchSessionRequestSchema.safeParse({ movieId: '3' }).success
    ).toBe(true);
    expect(SetWatchReadyRequestSchema.safeParse({ ready: true }).success).toBe(
      true
    );
    expect(
      CountdownWatchSessionRequestSchema.safeParse({ countdownSeconds: 5 })
        .success
    ).toBe(true);
    expect(
      WatchSessionMutationResponseSchema.safeParse({
        watchSession,
        version: 15,
      }).success
    ).toBe(true);
    expect(
      WatchSessionTimedResponseSchema.safeParse({
        watchSession,
        serverTime: 4000,
        version: 16,
      }).success
    ).toBe(true);

    // Seek requires positionSec; play/pause do not
    expect(
      PlaybackWatchSessionRequestSchema.safeParse({ action: 'seek' }).success
    ).toBe(false);
    expect(
      PlaybackWatchSessionRequestSchema.safeParse({
        action: 'seek',
        positionSec: 120,
      }).success
    ).toBe(true);
    expect(
      PlaybackWatchSessionRequestSchema.safeParse({
        action: 'pause',
        reason: 'Pipoca!',
      }).success
    ).toBe(true);

    expect(
      FinishWatchSessionRequestSchema.safeParse({
        markWatched: true,
        promptReviews: true,
      }).success
    ).toBe(true);
    expect(
      FinishWatchSessionResponseSchema.safeParse({
        watchSession: null,
        version: 17,
      }).success
    ).toBe(true);

    // Spotlight, Reviews, Podium
    expect(
      UpdateSpotlightRequestSchema.safeParse({ active: true, movieId: '5' })
        .success
    ).toBe(true);
    expect(
      UpdateSpotlightResponseSchema.safeParse({
        spotlight: room.spotlight,
        version: 18,
      }).success
    ).toBe(true);
    expect(
      UpsertReviewRequestSchema.safeParse({
        stars: 5,
        comment: 'Sensacional',
        hasSpoilers: true,
      }).success
    ).toBe(true);
    expect(
      UpsertReviewRequestSchema.safeParse({ stars: 6 }).success
    ).toBe(false);
    expect(
      ReviewMutationResponseSchema.safeParse({
        reviews: room.reviews['1'],
        averageRating: 5,
        version: 19,
      }).success
    ).toBe(true);
    expect(
      GetPodiumResponseSchema.safeParse({
        rankedMovies: [],
        universeAverages: [],
        awards: {
          favoriteUniverse: null,
          mostActiveCritic: null,
          mostDivisiveMovie: null,
        },
      }).success
    ).toBe(true);
  });
});

describe('WebSocket event schemas & protocol constants', () => {
  it('exposes exact protocol timeout and rate-limit constants', () => {
    expect(WS_CLOSE_CODES).toEqual({
      UNAUTHORIZED: 4001,
      PROTOCOL_ERROR: 4002,
      ROOM_NOT_FOUND: 4004,
    });
    expect(WS_AUTH_TIMEOUT_MS).toBe(5_000);
    expect(WS_PRESENCE_GRACE_MS).toBe(10_000);
    expect(WS_HEARTBEAT_INTERVAL_MS).toBe(15_000);
    expect(WS_REACTION_LIMIT).toEqual({ maxCount: 5, windowMs: 3_000 });
    expect(HOST_PIN_RATE_LIMIT).toEqual({ maxAttempts: 5, windowMs: 60_000 });
  });

  it('parses all 6 Client->Server WS events and rejects invalid emojis / malformed frames', () => {
    const clientEvents = [
      {
        type: 'room:subscribe',
        payload: { roomCode: 'doom-616', token: 'signed-token' },
      },
      { type: 'time:ping', payload: { clientSentAt: 1_765_000_000_000 } },
      { type: 'presence:heartbeat', payload: {} },
      { type: 'reaction:send', payload: { emoji: '🔥' } },
      {
        type: 'watch:pause_request',
        payload: { reason: 'Indo pegar água' },
      },
      {
        type: 'spotlight:update',
        payload: { active: true, movieId: '5' },
      },
      {
        type: 'stream:start',
        payload: { quality: '720p30', hasAudio: true },
      },
      { type: 'stream:stop', payload: {} },
      { type: 'stream:join', payload: {} },
      { type: 'stream:leave', payload: {} },
      {
        type: 'stream:signal',
        payload: {
          targetParticipantId: 'p-guest',
          streamId: 'stream-1',
          signal: {
            kind: 'ice',
            candidate: { candidate: 'candidate:1 1 UDP 2122260223 192.0.2.1 54321 typ host', sdpMid: '0', sdpMLineIndex: 0 },
          },
        },
      },
    ] as const;

    expect(WsClientEventSchema.options).toHaveLength(11);
    for (const evt of clientEvents) {
      expect(parseWsClientEvent(evt).success).toBe(true);
      expect(parseWsClientEvent(JSON.stringify(evt)).success).toBe(true);
    }
    expect(
      parseWsClientEvent({
        type: 'stream:start',
        payload: { quality: '1080p60', hasAudio: true },
      }).success
    ).toBe(true);

    // Reject non-whitelisted emoji, invalid quality, oversized SDP, & malformed JSON
    expect(
      parseWsClientEvent({ type: 'reaction:send', payload: { emoji: '💩' } })
        .success
    ).toBe(false);
    expect(
      parseWsClientEvent({
        type: 'stream:start',
        payload: { quality: '4k', hasAudio: true },
      }).success
    ).toBe(false);
    expect(
      parseWsClientEvent({
        type: 'stream:signal',
        payload: {
          targetParticipantId: 'p-guest',
          streamId: 'stream-1',
          signal: { kind: 'offer', sdp: 'x'.repeat(32_001) },
        },
      }).success
    ).toBe(false);
    expect(parseWsClientEvent('{invalid-json').success).toBe(false);
    expect(
      parseWsClientEvent({ type: 'unknown:event', payload: {} }).success
    ).toBe(false);
  });

  it('parses all 20 Server->Client WS events and enforces blind-voting invariant in voting:updated', () => {
    const room = createSampleRoomSnapshot();
    const now = 1_765_000_000_000;

    const serverEvents = [
      { type: 'room:snapshot', payload: { room, serverTime: now } },
      {
        type: 'time:pong',
        payload: { clientSentAt: now - 50, serverTime: now },
      },
      {
        type: 'presence:updated',
        payload: { participants: room.participants },
      },
      {
        type: 'settings:updated',
        payload: { settings: room.settings, version: 2 },
      },
      {
        type: 'movies:updated',
        payload: { movies: room.movies, version: 3 },
      },
      {
        type: 'progress:updated',
        payload: {
          watched: room.watched,
          lokiMode: 'full',
          lokiEpisodes: room.lokiEpisodes,
          seenBefore: room.seenBefore,
          version: 4,
        },
      },
      {
        type: 'voting:updated',
        payload: { voting: room.voting, version: 5 },
      },
      {
        type: 'voting:tiebreak_draw',
        payload: {
          candidates: ['3', '4'],
          winnerMovieId: '3',
          voting: room.voting,
          version: 6,
        },
      },
      {
        type: 'watch_session:updated',
        payload: { watchSession: null, serverTime: now, version: 7 },
      },
      {
        type: 'watch_session:pause_requested',
        payload: {
          byParticipantId: 'p-1',
          byName: 'Ana',
          reason: 'Banheiro',
          at: now,
        },
      },
      {
        type: 'spotlight:updated',
        payload: { spotlight: room.spotlight, version: 8 },
      },
      {
        type: 'review:updated',
        payload: { movieId: '1', reviews: room.reviews['1'], version: 9 },
      },
      {
        type: 'review:prompt',
        payload: { movieId: '1', movieTitle: 'X-Men: O Filme' },
      },
      {
        type: 'reaction:burst',
        payload: {
          id: 'rx-1',
          emoji: '💚',
          byParticipantId: 'p-host',
          byName: 'Victor',
          at: now,
        },
      },
      {
        type: 'activity:appended',
        payload: { event: room.activity[0] },
      },
      {
        type: 'stream:state',
        payload: {
          stream: {
            active: true,
            streamId: 'stream-1',
            hostParticipantId: 'p-host',
            hostName: 'Victor',
            quality: '720p30',
            hasAudio: true,
            viewerCount: 2,
            maxViewers: 6,
            startedAt: now,
          },
        },
      },
      {
        type: 'stream:viewer_joined',
        payload: {
          streamId: 'stream-1',
          viewerId: 'p-guest',
          viewerName: 'Ana',
        },
      },
      {
        type: 'stream:viewer_left',
        payload: {
          streamId: 'stream-1',
          viewerId: 'p-guest',
        },
      },
      {
        type: 'stream:signal',
        payload: {
          fromParticipantId: 'p-host',
          streamId: 'stream-1',
          signal: { kind: 'offer', sdp: 'v=0...' },
        },
      },
      {
        type: 'error',
        payload: {
          code: 'RATE_LIMITED',
          message: ERROR_MESSAGES_PT_BR.RATE_LIMITED,
        },
      },
    ] as const;

    expect(WsServerEventSchema.options).toHaveLength(20);
    for (const evt of serverEvents) {
      expect(parseWsServerEvent(evt).success).toBe(true);
      expect(parseWsServerEvent(JSON.stringify(evt)).success).toBe(true);
    }

    // Blind-voting tallies must be rejected inside WS voting:updated
    expect(
      parseWsServerEvent({
        type: 'voting:updated',
        payload: {
          version: 10,
          voting: {
            status: 'open',
            blind: true,
            totalVotes: 1,
            votedParticipantIds: ['p1'],
            votedParticipantNames: ['Ana'],
            myVotedMovieId: '3',
            winnerMovieId: null,
            tiedMovieIds: [],
            tallies: [
              {
                movieId: '3',
                count: 1,
                voterIds: ['p1'],
                voterNames: ['Ana'],
              },
            ],
          },
        },
      }).success
    ).toBe(false);
  });

  it('rejects LAN/metadata SSRF URLs, invisible/BiDi nicknames, Object.prototype movieIds, and amplified/duplicate backups', () => {
    for (const unsafeUrl of [
      'http://127.0.0.1:8080/admin',
      'http://169.254.169.254/latest/meta-data/',
      'http://192.168.1.1/p.jpg',
      'http://10.0.0.1/p.jpg',
      'http://172.16.0.1/p.jpg',
      'http://2130706433/p.jpg',
      'http://[::1]/p.jpg',
      'https://admin:secret@example.com/p.jpg',
    ]) {
      expect(SafeHttpUrlSchema.safeParse(unsafeUrl).success, unsafeUrl).toBe(false);
    }

    for (const badNick of ['\u200B\u200B', 'Host\u202EgnipooS', 'User\u0000Admin']) {
      expect(NicknameSchema.safeParse(badNick).success).toBe(false);
    }
    expect(NicknameSchema.safeParse('<script>window.__xss=1</script>').success).toBe(true);
    expect(NicknameSchema.safeParse('  Victor  ').data).toBe('Victor');

    for (const reservedId of ['toString', 'constructor', '__proto__']) {
      expect(MovieIdSchema.safeParse(reservedId).success, reservedId).toBe(false);
    }

    const baseExport = sanitizeRoomForExport(createSampleRoomSnapshot());
    const dupMovies = structuredClone(baseExport);
    dupMovies.movies[1]!.id = dupMovies.movies[0]!.id;
    expect(RoomBackupPayloadSchema.safeParse(dupMovies).success).toBe(false);

    const tooManyReviews = structuredClone(baseExport);
    tooManyReviews.reviews[baseExport.movies[0]!.id] = Array.from({ length: 101 }, (_, i) => ({
      participantName: 'Bot',
      stars: 5,
      comment: 'x',
      hasSpoilers: false,
      updatedAt: i,
    }));
    expect(RoomBackupPayloadSchema.safeParse(tooManyReviews).success).toBe(false);
  });
});
