import type { FastifyInstance } from 'fastify';
import {
  CastVoteRequestSchema,
  CountdownWatchSessionRequestSchema,
  FinishWatchSessionRequestSchema,
  OpenVotingRequestSchema,
  PlaybackWatchSessionRequestSchema,
  SetWatchReadyRequestSchema,
  StartWatchSessionRequestSchema,
  TiebreakVotingRequestSchema,
  UpdateSpotlightRequestSchema,
  UpsertReviewRequestSchema,
} from '@doomsday/shared';
import type { ServerConfig } from '../config.js';
import type { RoomRepository } from '../db/repository.js';
import { AppError } from '../errors.js';
import type { WsHub } from '../realtime/wsHub.js';
import { requireHost, requireMember } from './authContext.js';

export function registerPartyRoutes(
  app: FastifyInstance,
  deps: {
    config: ServerConfig;
    repo: RoomRepository;
    wsHub: WsHub;
  }
): void {
  const { config, repo, wsHub } = deps;
  const cookieSecurity = { corsOrigin: config.corsOrigin, isRender: config.isRender };

  // 19. POST /api/rooms/:code/voting/open
  app.post<{ Params: { code: string } }>('/api/rooms/:code/voting/open', async (req) => {
    const { roomCode, participant } = await requireHost(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const parsed = OpenVotingRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
    }
    const res = await repo.openVoting(roomCode, participant.nickname, parsed.data);
    const voting = await res.buildVotingForViewer(participant.id);
    await wsHub.broadcastVotingUpdated(roomCode, res.version, res.buildVotingForViewer);
    wsHub.broadcastToRoom(roomCode, {
      type: 'activity:appended',
      payload: { event: res.activity },
    });
    return { voting, version: res.version };
  });

  // 20. POST /api/rooms/:code/voting/reveal
  app.post<{ Params: { code: string } }>('/api/rooms/:code/voting/reveal', async (req) => {
    const { roomCode, participant } = await requireHost(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const res = await repo.revealVoting(roomCode, participant.nickname);
    const voting = await res.buildVotingForViewer(participant.id);
    await wsHub.broadcastVotingUpdated(roomCode, res.version, res.buildVotingForViewer);
    wsHub.broadcastToRoom(roomCode, {
      type: 'activity:appended',
      payload: { event: res.activity },
    });
    return { voting, version: res.version };
  });

  // 21. POST /api/rooms/:code/voting/tiebreak
  app.post<{ Params: { code: string } }>('/api/rooms/:code/voting/tiebreak', async (req) => {
    const { roomCode, participant } = await requireHost(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const parsed = TiebreakVotingRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
    }
    const res = await repo.tiebreakVoting(roomCode, participant.nickname, parsed.data);
    const voting = await res.buildVotingForViewer(participant.id);
    await wsHub.broadcastTiebreakDraw(
      roomCode,
      res.candidates,
      res.winnerMovieId,
      res.version,
      res.buildVotingForViewer
    );
    wsHub.broadcastToRoom(roomCode, {
      type: 'activity:appended',
      payload: { event: res.activity },
    });
    return {
      voting,
      winnerMovieId: res.winnerMovieId,
      candidates: res.candidates,
      version: res.version,
    };
  });

  // 22. POST /api/rooms/:code/voting/reset
  app.post<{ Params: { code: string } }>('/api/rooms/:code/voting/reset', async (req) => {
    const { roomCode, participant } = await requireHost(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const res = await repo.resetVoting(roomCode, participant.nickname);
    const voting = await res.buildVotingForViewer(participant.id);
    await wsHub.broadcastVotingUpdated(roomCode, res.version, res.buildVotingForViewer);
    wsHub.broadcastToRoom(roomCode, {
      type: 'activity:appended',
      payload: { event: res.activity },
    });
    return { voting, version: res.version };
  });

  // 23. PUT /api/rooms/:code/voting/vote
  app.put<{ Params: { code: string } }>('/api/rooms/:code/voting/vote', async (req) => {
    const { roomCode, participant } = await requireMember(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const parsed = CastVoteRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
    }
    const res = await repo.castVote(roomCode, participant, parsed.data.movieId);
    const voting = await res.buildVotingForViewer(participant.id);
    await wsHub.broadcastVotingUpdated(roomCode, res.version, res.buildVotingForViewer);
    wsHub.broadcastToRoom(roomCode, {
      type: 'activity:appended',
      payload: { event: res.activity },
    });
    return { voting, version: res.version };
  });

  // 24. DELETE /api/rooms/:code/voting/vote
  app.delete<{ Params: { code: string } }>('/api/rooms/:code/voting/vote', async (req) => {
    const { roomCode, participant } = await requireMember(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const res = await repo.removeVote(roomCode, participant);
    const voting = await res.buildVotingForViewer(participant.id);
    await wsHub.broadcastVotingUpdated(roomCode, res.version, res.buildVotingForViewer);
    return { voting, version: res.version };
  });

  // 25. POST /api/rooms/:code/watch-session/start
  app.post<{ Params: { code: string } }>('/api/rooms/:code/watch-session/start', async (req) => {
    const { roomCode, participant } = await requireHost(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const parsed = StartWatchSessionRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
    }
    const res = await repo.startWatchSession(roomCode, participant, parsed.data.movieId);
    wsHub.broadcastToRoom(roomCode, {
      type: 'watch_session:updated',
      payload: {
        watchSession: res.watchSession,
        serverTime: Date.now(),
        version: res.version,
      },
    });
    wsHub.broadcastToRoom(roomCode, {
      type: 'activity:appended',
      payload: { event: res.activity },
    });
    return { watchSession: res.watchSession, version: res.version };
  });

  // 26. PUT /api/rooms/:code/watch-session/ready
  app.put<{ Params: { code: string } }>('/api/rooms/:code/watch-session/ready', async (req) => {
    const { roomCode, participant } = await requireMember(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const parsed = SetWatchReadyRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
    }
    const res = await repo.setWatchReady(roomCode, participant.id, parsed.data.ready);
    wsHub.broadcastToRoom(roomCode, {
      type: 'watch_session:updated',
      payload: {
        watchSession: res.watchSession,
        serverTime: Date.now(),
        version: res.version,
      },
    });
    return res;
  });

  // 27. POST /api/rooms/:code/watch-session/countdown
  app.post<{ Params: { code: string } }>(
    '/api/rooms/:code/watch-session/countdown',
    async (req) => {
      const { roomCode, participant } = await requireHost(
        req,
        req.params.code,
        repo,
        wsHub,
        config.tokenSecret,
        cookieSecurity
      );
      const parsed = CountdownWatchSessionRequestSchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
      }
      const res = await repo.startWatchCountdown(
        roomCode,
        participant.nickname,
        parsed.data.countdownSeconds ?? 3
      );
      wsHub.broadcastToRoom(roomCode, {
        type: 'watch_session:updated',
        payload: {
          watchSession: res.watchSession,
          serverTime: res.serverTime,
          version: res.version,
        },
      });
      wsHub.broadcastToRoom(roomCode, {
        type: 'activity:appended',
        payload: { event: res.activity },
      });
      return {
        watchSession: res.watchSession,
        serverTime: res.serverTime,
        version: res.version,
      };
    }
  );

  // 28. POST /api/rooms/:code/watch-session/playback
  app.post<{ Params: { code: string } }>(
    '/api/rooms/:code/watch-session/playback',
    async (req) => {
      const { roomCode, participant } = await requireHost(
        req,
        req.params.code,
        repo,
        wsHub,
        config.tokenSecret,
        cookieSecurity
      );
      const parsed = PlaybackWatchSessionRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
      }
      const res = await repo.controlWatchPlayback(roomCode, participant.nickname, parsed.data);
      wsHub.broadcastToRoom(roomCode, {
        type: 'watch_session:updated',
        payload: {
          watchSession: res.watchSession,
          serverTime: res.serverTime,
          version: res.version,
        },
      });
      wsHub.broadcastToRoom(roomCode, {
        type: 'activity:appended',
        payload: { event: res.activity },
      });
      return {
        watchSession: res.watchSession,
        serverTime: res.serverTime,
        version: res.version,
      };
    }
  );

  // 29. POST /api/rooms/:code/watch-session/finish
  app.post<{ Params: { code: string } }>('/api/rooms/:code/watch-session/finish', async (req) => {
    const { roomCode, participant } = await requireHost(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const parsed = FinishWatchSessionRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
    }
    const res = await repo.finishWatchSession(roomCode, participant, parsed.data);
    wsHub.broadcastToRoom(roomCode, {
      type: 'watch_session:updated',
      payload: {
        watchSession: null,
        serverTime: Date.now(),
        version: res.version,
      },
    });
    if (res.markedWatched) {
      wsHub.broadcastToRoom(roomCode, {
        type: 'progress:updated',
        payload: {
          watched: res.watched,
          lokiMode: res.lokiMode,
          lokiEpisodes: res.lokiEpisodes,
          seenBefore: res.seenBefore,
          version: res.version,
        },
      });
    }
    if (res.promptReviews) {
      wsHub.broadcastToRoom(roomCode, {
        type: 'review:prompt',
        payload: {
          movieId: res.movieId,
          movieTitle: res.movieTitle,
        },
      });
    }
    wsHub.broadcastToRoom(roomCode, {
      type: 'activity:appended',
      payload: { event: res.activity },
    });
    return { watchSession: null, version: res.version };
  });

  // 30. PATCH /api/rooms/:code/spotlight
  app.patch<{ Params: { code: string } }>('/api/rooms/:code/spotlight', async (req) => {
    const { roomCode, participant } = await requireHost(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const parsed = UpdateSpotlightRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
    }
    const res = await repo.updateSpotlight(roomCode, participant.id, parsed.data);
    wsHub.broadcastToRoom(roomCode, {
      type: 'spotlight:updated',
      payload: res,
    });
    return res;
  });

  // 31. PUT /api/rooms/:code/movies/:id/review
  app.put<{ Params: { code: string; id: string } }>(
    '/api/rooms/:code/movies/:id/review',
    async (req) => {
      const { roomCode, participant } = await requireMember(
        req,
        req.params.code,
        repo,
        wsHub,
        config.tokenSecret,
        cookieSecurity
      );
      const parsed = UpsertReviewRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
      }
      const res = await repo.upsertReview(
        roomCode,
        participant,
        req.params.id,
        parsed.data
      );
      wsHub.broadcastToRoom(roomCode, {
        type: 'review:updated',
        payload: {
          movieId: req.params.id,
          reviews: res.reviews,
          version: res.version,
        },
      });
      wsHub.broadcastToRoom(roomCode, {
        type: 'activity:appended',
        payload: { event: res.activity },
      });
      return {
        reviews: res.reviews,
        averageRating: res.averageRating,
        version: res.version,
      };
    }
  );

  // 32. DELETE /api/rooms/:code/movies/:id/review
  app.delete<{ Params: { code: string; id: string } }>(
    '/api/rooms/:code/movies/:id/review',
    async (req) => {
      const { roomCode, participant } = await requireMember(
        req,
        req.params.code,
        repo,
        wsHub,
        config.tokenSecret,
        cookieSecurity
      );
      const res = await repo.deleteReview(roomCode, participant.id, req.params.id);
      wsHub.broadcastToRoom(roomCode, {
        type: 'review:updated',
        payload: {
          movieId: req.params.id,
          reviews: res.reviews,
          version: res.version,
        },
      });
      return res;
    }
  );

  // 33. GET /api/rooms/:code/podium
  app.get<{ Params: { code: string } }>('/api/rooms/:code/podium', async (req) => {
    const { roomCode } = await requireMember(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    return repo.getPodium(roomCode);
  });
}
