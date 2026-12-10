import type { FastifyInstance } from 'fastify';
import {
  DEFAULT_TARGET_DATE,
  DOOMSDAY_CATALOG,
  LOKI_EPISODES,
  TmdbSearchQuerySchema,
} from '@doomsday/shared';
import type { ServerConfig } from '../config.js';
import { AppError } from '../errors.js';
import { searchTmdbTitles } from '../services/tmdbService.js';
import { verifySessionToken } from '../services/authService.js';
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
  const { config } = deps;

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

    const queryParsed = TmdbSearchQuerySchema.safeParse(req.query);
    if (!queryParsed.success) {
      throw new AppError('VALIDATION_ERROR', undefined, queryParsed.error.flatten());
    }

    const results = await searchTmdbTitles(queryParsed.data.q, config.tmdbApiKey);
    return { results };
  });
}
