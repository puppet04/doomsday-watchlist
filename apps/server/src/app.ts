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
import {
  isLoopbackIp,
  PinRateLimiter,
  SlidingWindowRateLimiter,
} from './services/authService.js';
import { isSecureRequest } from './services/cookieService.js';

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
  const mutationLimiter = new SlidingWindowRateLimiter(180, 60_000);

  const app = Fastify({
    logger: process.env.NODE_ENV === 'test' ? false : true,
    trustProxy: config.isRender,
    bodyLimit: 512 * 1024,
  });

  const corsAllowed = config.corsOrigin
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const renderExternalOrigin = (() => {
    const raw = process.env.RENDER_EXTERNAL_URL?.trim();
    if (!raw) return '';
    try {
      return new URL(raw).origin;
    } catch {
      return '';
    }
  })();

  const isAllowedOrigin = (origin: string | undefined, reqHost?: string): boolean => {
    if (!origin) return true;
    if (corsAllowed.includes('*') || corsAllowed.includes(origin)) {
      return true;
    }
    if (renderExternalOrigin && origin === renderExternalOrigin) {
      return true;
    }
    try {
      const parsed = new URL(origin);
      if (reqHost && parsed.host === reqHost) {
        return true;
      }
      if (!config.isRender && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
        return true;
      }
    } catch {
      return false;
    }
    return false;
  };

  await app.register(cors, {
    credentials: true,
    origin: (origin, cb) => {
      cb(null, isAllowedOrigin(origin));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });

  app.addHook('onRequest', async (req) => {
    if (
      (req.method === 'POST' ||
        req.method === 'PUT' ||
        req.method === 'PATCH' ||
        req.method === 'DELETE') &&
      !isLoopbackIp(req.ip)
    ) {
      mutationLimiter.assertAllowed(req.ip);
      mutationLimiter.recordAttempt(req.ip);
    }
  });

  const connectSrc = config.isRender
    ? "'self' ws: wss: https:"
    : "'self' ws: wss: https: http:";
  const imgSrc = config.isRender ? "'self' https: data:" : "'self' https: http: data:";
  const cspHeader = [
    "default-src 'self'",
    "script-src 'self'",
    "object-src 'none'",
    `img-src ${imgSrc}`,
    "media-src 'self' blob:",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    `connect-src ${connectSrc}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');

  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    reply.header('Cross-Origin-Opener-Policy', 'same-origin');
    reply.header('Content-Security-Policy', cspHeader);
    if (isSecureRequest(req, config.isRender)) {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (req.url.startsWith('/api/') || req.url === '/api') {
      reply.header('Cache-Control', 'no-store, private');
    } else if (req.url.startsWith('/assets/')) {
      reply.header('Cache-Control', 'public, max-age=31536000, immutable');
    } else if (req.url === '/' || req.url === '/index.html') {
      reply.header('Cache-Control', 'no-cache');
    }
    return payload;
  });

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
    if (maybeFastifyErr?.statusCode === 415) {
      return reply.status(415).send({
        error: {
          code: 'UNSUPPORTED_MEDIA_TYPE',
          message: maybeFastifyErr.message || 'Content-Type não suportado. Envie application/json.',
        },
      });
    }
    if (maybeFastifyErr?.statusCode === 413) {
      return reply.status(413).send({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Payload excede o limite máximo permitido.',
        },
      });
    }
    if (maybeFastifyErr?.statusCode === 400) {
      return reply
        .status(400)
        .send(createErrorEnvelope('VALIDATION_ERROR', maybeFastifyErr.message));
    }
    if (
      typeof maybeFastifyErr?.statusCode === 'number' &&
      maybeFastifyErr.statusCode >= 400 &&
      maybeFastifyErr.statusCode < 500
    ) {
      return reply.status(maybeFastifyErr.statusCode).send({
        error: {
          code: maybeFastifyErr.code ?? 'VALIDATION_ERROR',
          message: maybeFastifyErr.message || 'Requisição inválida.',
        },
      });
    }
    app.log.error(err);
    return reply
      .status(500)
      .send({ error: { code: 'INTERNAL_ERROR', message: 'Erro interno no servidor.' } });
  });

  registerSystemRoutes(app, { config, repo, wsHub });
  registerRoomRoutes(app, { config, repo, wsHub, pinLimiter });
  registerPartyRoutes(app, { config, repo, wsHub });

  app.get(
    '/ws',
    {
      websocket: true,
      preValidation: async (req, reply) => {
        const origin = req.headers.origin;
        if (origin && !isAllowedOrigin(origin, req.headers.host)) {
          return reply
            .status(403)
            .send(createErrorEnvelope('UNAUTHORIZED', 'Origem WebSocket não autorizada.'));
        }
      },
    },
    (socket) => {
      wsHub.handleConnection(socket);
    }
  );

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
