import type { FastifyInstance } from 'fastify';
import {
  CatalogSearchQuerySchema,
  DEFAULT_TARGET_DATE,
  DOOMSDAY_CATALOG,
  LOKI_EPISODES,
  TmdbSearchQuerySchema,
} from '@doomsday/shared';
import type { ServerConfig } from '../config.js';
import { AppError } from '../errors.js';
import { searchCatalogTitles } from '../services/movieSearchService.js';
import { searchTmdbTitles } from '../services/tmdbService.js';
import {
  SlidingWindowRateLimiter,
  verifySessionToken,
} from '../services/authService.js';
import { getSessionCookie } from '../services/cookieService.js';
import type { RoomRepository } from '../db/repository.js';
import type { WsHub } from '../realtime/wsHub.js';

export function registerSystemRoutes(
  app: FastifyInstance,
  deps: {
    config: ServerConfig;
    repo: RoomRepository;
    wsHub: WsHub;
  }
): void {
  const { config, repo, wsHub } = deps;
  const tmdbLimiter = new SlidingWindowRateLimiter(30, 60_000);

  app.get('/api/health', async () => ({
    status: 'ok' as const,
    serverTime: Date.now(),
    dbMode: config.dbMode,
    persistent: config.persistent,
    ephemeralWarning: config.ephemeralWarning,
    tmdbEnabled: config.tmdbApiKey.length > 0,
  }));

  app.get('/api/catalog/doomsday', async () => ({
    movies: DOOMSDAY_CATALOG,
    lokiEpisodes: LOKI_EPISODES,
    defaultTargetDate: DEFAULT_TARGET_DATE,
  }));

  app.get('/api/tmdb/search', async (req) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError('UNAUTHORIZED');
    }
    const token = authHeader.slice('Bearer '.length).trim();
    const payload = verifySessionToken(token, config.tokenSecret);
    if (!payload) {
      throw new AppError('UNAUTHORIZED');
    }

    const participant = await repo.getParticipantById(
      payload.roomCode,
      payload.participantId,
      wsHub.getOnlineParticipantIds(payload.roomCode)
    );
    if (!participant) {
      throw new AppError('UNAUTHORIZED');
    }

    const rateKey = `${payload.roomCode}:${participant.id}`;
    tmdbLimiter.assertAllowed(rateKey);
    tmdbLimiter.recordAttempt(rateKey);

    if (!config.tmdbApiKey || config.tmdbApiKey.trim().length === 0) {
      throw new AppError('TMDB_NOT_CONFIGURED');
    }
    if (!participant.isHost) {
      throw new AppError('FORBIDDEN_HOST_ONLY');
    }

    const queryParsed = TmdbSearchQuerySchema.safeParse(req.query);
    if (!queryParsed.success) {
      throw new AppError('VALIDATION_ERROR', undefined, queryParsed.error.flatten());
    }

    const results = await searchTmdbTitles(queryParsed.data.q, config.tmdbApiKey);
    return { results };
  });

  app.get('/api/catalog/search', async (req) => {
    const authHeader = req.headers.authorization;
    const cookieToken = getSessionCookie(req.headers.cookie);

    let payload: ReturnType<typeof verifySessionToken> = null;
    if (authHeader !== undefined) {
      if (!authHeader.startsWith('Bearer ')) {
        throw new AppError('UNAUTHORIZED');
      }
      const bearerToken = authHeader.slice('Bearer '.length).trim();
      const bearerPayload = verifySessionToken(bearerToken, config.tokenSecret);
      if (!bearerPayload) {
        throw new AppError('UNAUTHORIZED');
      }
      if (cookieToken) {
        const cookiePayload = verifySessionToken(cookieToken, config.tokenSecret);
        if (
          cookiePayload &&
          cookiePayload.roomCode === bearerPayload.roomCode &&
          cookiePayload.participantId !== bearerPayload.participantId
        ) {
          throw new AppError('UNAUTHORIZED');
        }
      }
      payload = bearerPayload;
    } else if (cookieToken) {
      payload = verifySessionToken(cookieToken, config.tokenSecret);
    }

    if (!payload) {
      throw new AppError('UNAUTHORIZED');
    }

    const participant = await repo.getParticipantById(
      payload.roomCode,
      payload.participantId,
      wsHub.getOnlineParticipantIds(payload.roomCode)
    );
    if (!participant) {
      throw new AppError('UNAUTHORIZED');
    }

    const rateKey = `${payload.roomCode}:${participant.id}`;
    tmdbLimiter.assertAllowed(rateKey);
    tmdbLimiter.recordAttempt(rateKey);

    const queryParsed = CatalogSearchQuerySchema.safeParse(req.query);
    if (!queryParsed.success) {
      throw new AppError('VALIDATION_ERROR', undefined, queryParsed.error.flatten());
    }

    const results = await searchCatalogTitles(queryParsed.data.q, config.tmdbApiKey || undefined);
    return { results };
  });
}
