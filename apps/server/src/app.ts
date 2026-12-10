import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import { ZodError } from 'zod';
import { createErrorEnvelope } from '@doomsday/shared';
import { loadConfig, type ServerConfig, type ServerConfigOverrides } from './config.js';
import { createDbAdapter, type DbAdapter } from './db/adapter.js';
import { RoomRepository } from './db/repository.js';
import { AppError } from './errors.js';
import { WsHub } from './realtime/wsHub.js';
import { registerPartyRoutes } from './routes/partyRoutes.js';
import { registerRoomRoutes } from './routes/roomRoutes.js';
import { registerSystemRoutes } from './routes/systemRoutes.js';
import { PinRateLimiter } from './services/authService.js';

export interface BuiltServer {
  app: FastifyInstance;
  config: ServerConfig;
  db: DbAdapter;
  repo: RoomRepository;
  wsHub: WsHub;
}

export async function buildServer(
  overrides: ServerConfigOverrides = {}
): Promise<BuiltServer> {
  const config = loadConfig(overrides);
  const db = await createDbAdapter(config);
  const repo = new RoomRepository(db);
  const wsHub = new WsHub(repo, config.tokenSecret);
  const pinLimiter = new PinRateLimiter();

  const app = Fastify({
    logger: process.env.NODE_ENV === 'test' ? false : true,
  });

  const corsAllowed = config.corsOrigin
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || corsAllowed.includes('*') || corsAllowed.includes(origin)) {
        cb(null, true);
        return;
      }
      // Allow localhost / 127.0.0.1 in non-strict setups if same host
      try {
        const parsed = new URL(origin);
        if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
          cb(null, true);
          return;
        }
      } catch {
        // ignore invalid origin URL
      }
      cb(null, false);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  await app.register(websocket);

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof AppError) {
      return reply
        .status(err.status)
        .send(createErrorEnvelope(err.code, err.message, err.details));
    }
    if (err instanceof ZodError) {
      return reply
        .status(400)
        .send(createErrorEnvelope('VALIDATION_ERROR', undefined, err.flatten()));
    }
    const maybeFastifyErr = err as { statusCode?: number; code?: string; message?: string };
    if (maybeFastifyErr?.statusCode === 400) {
      return reply
        .status(400)
        .send(createErrorEnvelope('VALIDATION_ERROR', maybeFastifyErr.message));
    }
    app.log.error(err);
    return reply
      .status(500)
      .send({ error: { code: 'INTERNAL_ERROR', message: 'Erro interno no servidor.' } });
  });

  registerSystemRoutes(app, { config, repo, wsHub });
  registerRoomRoutes(app, { config, repo, wsHub, pinLimiter });
  registerPartyRoutes(app, { config, repo, wsHub });

  app.get('/ws', { websocket: true }, (socket) => {
    wsHub.handleConnection(socket);
  });

  if (config.staticDir && fs.existsSync(path.join(config.staticDir, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: config.staticDir,
      wildcard: false,
    });

    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url === '/api' || req.url.startsWith('/ws')) {
        return reply
          .status(404)
          .send(createErrorEnvelope('ROOM_NOT_FOUND', 'Rota da API não encontrada.'));
      }
      if (req.method === 'GET' || req.method === 'HEAD') {
        return reply.sendFile('index.html');
      }
      return reply
        .status(404)
        .send(createErrorEnvelope('ROOM_NOT_FOUND', 'Recurso não encontrado.'));
    });
  } else {
    app.setNotFoundHandler((_req, reply) =>
      reply
        .status(404)
        .send(createErrorEnvelope('ROOM_NOT_FOUND', 'Rota não encontrada.'))
    );
  }

  app.addHook('onClose', async () => {
    wsHub.close();
    await db.close();
  });

  return { app, config, db, repo, wsHub };
}
