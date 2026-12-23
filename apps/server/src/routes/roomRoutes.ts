import type { FastifyInstance } from 'fastify';
import {
  AddMovieRequestSchema,
  CreateRoomRequestSchema,
  HostAuthRequestSchema,
  ImportRoomRequestSchema,
  JoinRoomRequestSchema,
  RoomCodeSchema,
  SetSeenBeforeRequestSchema,
  SetWatchedRequestSchema,
  UpdateLokiRequestSchema,
  UpdateMeRequestSchema,
  UpdateSettingsRequestSchema,
  sanitizeRoomCode,
  sanitizeRoomForExport,
} from '@doomsday/shared';
import type { ServerConfig } from '../config.js';
import type { RoomRepository } from '../db/repository.js';
import { AppError } from '../errors.js';
import type { WsHub } from '../realtime/wsHub.js';
import {
  PinRateLimiter,
  SlidingWindowRateLimiter,
  isLoopbackIp,
  signSessionToken,
  verifyHostPin,
  verifySessionToken,
} from '../services/authService.js';
import {
  buildSessionCookie,
  getSessionCookie,
  isSecureRequest,
  isTrustedCookieMutationOrigin,
} from '../services/cookieService.js';
import { requireHost, requireMember } from './authContext.js';

function isDisallowedRenderPosterHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '::' ||
    lower.startsWith('fe80:') ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('::ffff:')
  ) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

function assertRenderPosterHostAllowed(
  posterUrl: string | null | undefined,
  isRender: boolean,
  errCode: 'VALIDATION_ERROR' | 'INVALID_BACKUP'
): void {
  if (!isRender || !posterUrl) return;
  try {
    const parsed = new URL(posterUrl);
    if (parsed.protocol !== 'https:') {
      throw new AppError(errCode, 'Em produção, a URL do pôster deve usar HTTPS.');
    }
    if (isDisallowedRenderPosterHost(parsed.hostname)) {
      throw new AppError(errCode, 'URL local ou privada não permitida em produção.');
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(errCode, 'URL do pôster inválida.');
  }
}

export function registerRoomRoutes(
  app: FastifyInstance,
  deps: {
    config: ServerConfig;
    repo: RoomRepository;
    wsHub: WsHub;
    pinLimiter: PinRateLimiter;
  }
): void {
  const { config, repo, wsHub, pinLimiter } = deps;
  const cookieSecurity = { corsOrigin: config.corsOrigin, isRender: config.isRender };
  const inviteLimiter = new SlidingWindowRateLimiter(10, 60_000);
  const existsLimiter = new SlidingWindowRateLimiter(30, 60_000);
  const createLimiter = new SlidingWindowRateLimiter(15, 10 * 60_000);
  const addMovieLimiter = new SlidingWindowRateLimiter(20, 60_000);

  // 4. POST /api/rooms
  app.post('/api/rooms', async (req, reply) => {
    if (!isLoopbackIp(req.ip)) {
      createLimiter.assertAllowed(req.ip);
      createLimiter.recordAttempt(req.ip);
    }

    const parsed = CreateRoomRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
    }

    const online = parsed.data.code
      ? wsHub.getOnlineParticipantIds(parsed.data.code)
      : new Set<string>();
    const { room, participant, inviteKey } = await repo.createRoom(parsed.data, online);
    const token = signSessionToken(
      {
        participantId: participant.id,
        roomCode: room.code,
        iat: Date.now(),
      },
      config.tokenSecret
    );

    reply.header('Set-Cookie', buildSessionCookie(token, isSecureRequest(req, config.isRender)));
    return reply.status(201).send({
      room,
      participant,
      token,
      ...(inviteKey ? { inviteKey } : {}),
    });
  });

  // 5. GET /api/rooms/:code/exists
  app.get<{ Params: { code: string }; Querystring: { inviteKey?: string } }>(
    '/api/rooms/:code/exists',
    async (req) => {
      if (!isLoopbackIp(req.ip)) {
        existsLimiter.assertAllowed(req.ip);
        existsLimiter.recordAttempt(req.ip);
      }
      const code = sanitizeRoomCode(req.params.code);
      if (!code) {
        return { exists: false };
      }
      const inviteKey =
        typeof req.query?.inviteKey === 'string' ? req.query.inviteKey : undefined;
      return repo.roomExists(code, wsHub.getOnlineCount(code), inviteKey);
    }
  );

  // 5b. GET /api/rooms/:code/invite (Host-only)
  app.get<{ Params: { code: string } }>('/api/rooms/:code/invite', async (req) => {
    const ctx = await requireHost(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const inviteKey = await repo.getInviteKey(ctx.roomCode);
    return { inviteKey };
  });

  // 5c. POST /api/rooms/:code/invite/rotate (Host-only)
  app.post<{ Params: { code: string } }>('/api/rooms/:code/invite/rotate', async (req) => {
    const ctx = await requireHost(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const inviteKey = await repo.rotateInviteKey(ctx.roomCode);
    return { inviteKey };
  });

  // 6. POST /api/rooms/:code/join
  app.post<{ Params: { code: string } }>('/api/rooms/:code/join', async (req, reply) => {
    const codeCheck = RoomCodeSchema.safeParse(req.params.code);
    if (!codeCheck.success) {
      throw new AppError('VALIDATION_ERROR', undefined, codeCheck.error.flatten());
    }
    const parsed = JoinRoomRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
    }

    const code = codeCheck.data;
    const inviteRateKey = `${req.ip}:${code}`;
    inviteLimiter.assertAllowed(inviteRateKey);

    const pinRateKey = `pin-join:${req.ip}:${code}`;
    if (parsed.data.hostPin) {
      pinLimiter.consumeAttempt(pinRateKey);
    }

    let resumeParticipantId: string | undefined;
    if (parsed.data.resumeToken) {
      const tokenPayload = verifySessionToken(parsed.data.resumeToken, config.tokenSecret);
      if (tokenPayload && tokenPayload.roomCode === code) {
        resumeParticipantId = tokenPayload.participantId;
      }
    }

    let cookieParticipantId: string | undefined;
    const cookieToken = getSessionCookie(req.headers.cookie);
    if (cookieToken && isTrustedCookieMutationOrigin(req, cookieSecurity)) {
      const cookiePayload = verifySessionToken(cookieToken, config.tokenSecret);
      if (cookiePayload && cookiePayload.roomCode === code) {
        cookieParticipantId = cookiePayload.participantId;
      }
    }

    const { room, participant, joinedNew } = await repo.joinRoom(
      code,
      {
        nickname: parsed.data.nickname,
        avatarColor: parsed.data.avatarColor,
        resumeParticipantId,
        cookieParticipantId,
        inviteKey: parsed.data.inviteKey,
        hostPin: parsed.data.hostPin,
        onPinSuccess: () => pinLimiter.clear(pinRateKey),
        onInvalidInvite: () => inviteLimiter.recordAttempt(inviteRateKey),
      },
      wsHub.getOnlineParticipantIds(code)
    );

    inviteLimiter.clear(inviteRateKey);

    const token = signSessionToken(
      {
        participantId: participant.id,
        roomCode: code,
        iat: Date.now(),
      },
      config.tokenSecret
    );

    if (joinedNew && room.activity[0]) {
      wsHub.broadcastToRoom(code, {
        type: 'activity:appended',
        payload: { event: room.activity[0] },
      });
    }
    await wsHub.broadcastPresence(code);

    reply.header('Set-Cookie', buildSessionCookie(token, isSecureRequest(req, config.isRender)));
    return { room, participant, token };
  });

  // 7. GET /api/rooms/:code
  app.get<{ Params: { code: string } }>('/api/rooms/:code', async (req) => {
    const { roomCode, participant } = await requireMember(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const room = await repo.getSnapshot(
      roomCode,
      participant.id,
      wsHub.getOnlineParticipantIds(roomCode)
    );
    return { room, serverTime: Date.now() };
  });

  // 8. PATCH /api/rooms/:code/me
  app.patch<{ Params: { code: string } }>('/api/rooms/:code/me', async (req) => {
    const { roomCode, participant } = await requireMember(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const parsed = UpdateMeRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
    }
    const updated = await repo.updateMe(
      roomCode,
      participant.id,
      parsed.data,
      wsHub.getOnlineParticipantIds(roomCode)
    );
    wsHub.updateParticipantNickname(roomCode, participant.id, updated.nickname);
    await wsHub.broadcastPresence(roomCode);
    return { participant: updated };
  });

  // 9. GET /api/rooms/:code/export
  app.get<{ Params: { code: string } }>('/api/rooms/:code/export', async (req) => {
    const { roomCode, participant } = await requireMember(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const room = await repo.getSnapshot(
      roomCode,
      participant.id,
      wsHub.getOnlineParticipantIds(roomCode)
    );
    return sanitizeRoomForExport(room);
  });

  // 10. POST /api/rooms/:code/import
  app.post<{ Params: { code: string } }>('/api/rooms/:code/import', async (req) => {
    const { roomCode, participant } = await requireHost(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const parsed = ImportRoomRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('INVALID_BACKUP', undefined, parsed.error.flatten());
    }
    for (const movie of parsed.data.backup.movies) {
      assertRenderPosterHostAllowed(movie.posterUrl, config.isRender, 'INVALID_BACKUP');
    }
    const { room, version } = await repo.importBackup(
      roomCode,
      participant,
      parsed.data.backup,
      wsHub.getOnlineParticipantIds(roomCode)
    );
    wsHub.broadcastToRoom(roomCode, {
      type: 'room:snapshot',
      payload: { room, serverTime: Date.now() },
    });
    return { room, version };
  });

  // 11. POST /api/rooms/:code/host/auth
  app.post<{ Params: { code: string } }>('/api/rooms/:code/host/auth', async (req) => {
    const { roomCode, participant } = await requireMember(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const parsed = HostAuthRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
    }

    const rateKey = `${roomCode}:${participant.id}`;
    pinLimiter.consumeAttempt(rateKey);

    const pinHash = await repo.getHostPinHash(roomCode);
    const valid = verifyHostPin(parsed.data.pin, pinHash);
    if (!valid) {
      throw new AppError('INVALID_PIN');
    }

    pinLimiter.clear(rateKey);
    const { activity } = await repo.setParticipantHost(
      roomCode,
      participant.id,
      true,
      participant.nickname
    );
    await wsHub.broadcastPresence(roomCode);
    if (activity) {
      wsHub.broadcastToRoom(roomCode, {
        type: 'activity:appended',
        payload: { event: activity },
      });
    }
    return { isHost: true as const };
  });

  // 12. POST /api/rooms/:code/host/leave
  app.post<{ Params: { code: string } }>('/api/rooms/:code/host/leave', async (req) => {
    const { roomCode, participant } = await requireHost(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    await repo.setParticipantHost(roomCode, participant.id, false, participant.nickname);
    wsHub.stopStreamIfHost(roomCode, participant.id);
    await wsHub.broadcastPresence(roomCode);
    return { isHost: false as const };
  });

  // 13. PATCH /api/rooms/:code/settings
  app.patch<{ Params: { code: string } }>('/api/rooms/:code/settings', async (req) => {
    const { roomCode, participant } = await requireHost(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const parsed = UpdateSettingsRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
    }
    const { settings, version, activity } = await repo.updateSettings(
      roomCode,
      participant.nickname,
      parsed.data
    );
    wsHub.broadcastToRoom(roomCode, {
      type: 'settings:updated',
      payload: { settings, version },
    });
    wsHub.broadcastToRoom(roomCode, {
      type: 'activity:appended',
      payload: { event: activity },
    });
    return { settings, version };
  });

  // 14. POST /api/rooms/:code/movies
  app.post<{ Params: { code: string } }>('/api/rooms/:code/movies', async (req, reply) => {
    const { roomCode, participant } = await requireMember(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const rateKey = `${roomCode}:${participant.id}`;
    addMovieLimiter.assertAllowed(rateKey);
    addMovieLimiter.recordAttempt(rateKey);
    const parsed = AddMovieRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
    }
    assertRenderPosterHostAllowed(parsed.data.posterUrl, config.isRender, 'VALIDATION_ERROR');
    const { movie, movies, version, activity } = await repo.addCustomMovie(
      roomCode,
      participant.nickname,
      parsed.data
    );
    wsHub.broadcastToRoom(roomCode, {
      type: 'movies:updated',
      payload: { movies, version },
    });
    wsHub.broadcastToRoom(roomCode, {
      type: 'activity:appended',
      payload: { event: activity },
    });
    return reply.status(201).send({ movie, version });
  });

  // 15. DELETE /api/rooms/:code/movies/:id
  app.delete<{ Params: { code: string; id: string } }>(
    '/api/rooms/:code/movies/:id',
    async (req) => {
      const { roomCode, participant } = await requireHost(
        req,
        req.params.code,
        repo,
        wsHub,
        config.tokenSecret,
        cookieSecurity
      );
      const { removedMovieId, movies, version, activity } = await repo.deleteMovie(
        roomCode,
        participant.nickname,
        req.params.id
      );
      wsHub.broadcastToRoom(roomCode, {
        type: 'movies:updated',
        payload: { movies, version },
      });
      wsHub.broadcastToRoom(roomCode, {
        type: 'activity:appended',
        payload: { event: activity },
      });
      return { removedMovieId, version };
    }
  );

  // 16. PUT /api/rooms/:code/movies/:id/watched
  app.put<{ Params: { code: string; id: string } }>(
    '/api/rooms/:code/movies/:id/watched',
    async (req) => {
      const { roomCode, participant } = await requireMember(
        req,
        req.params.code,
        repo,
        wsHub,
        config.tokenSecret,
        cookieSecurity
      );
      const parsed = SetWatchedRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
      }
      const res = await repo.setWatched(
        roomCode,
        participant,
        req.params.id,
        parsed.data.watched
      );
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
      wsHub.broadcastToRoom(roomCode, {
        type: 'activity:appended',
        payload: { event: res.activity },
      });
      // Re-broadcast voting state only when voting is open/revealed in case watched status excluded active votes
      if (res.votingStatus !== 'closed') {
        const buildVotingForViewer = await repo.createVotingStateBuilder(roomCode);
        await wsHub.broadcastVotingUpdated(roomCode, res.version, buildVotingForViewer);
      }
      return { watched: res.watched, version: res.version };
    }
  );

  // 17. PUT /api/rooms/:code/movies/:id/seen-before
  app.put<{ Params: { code: string; id: string } }>(
    '/api/rooms/:code/movies/:id/seen-before',
    async (req) => {
      const { roomCode, participant } = await requireMember(
        req,
        req.params.code,
        repo,
        wsHub,
        config.tokenSecret,
        cookieSecurity
      );
      const parsed = SetSeenBeforeRequestSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
      }
      const res = await repo.setSeenBefore(
        roomCode,
        participant,
        req.params.id,
        parsed.data.seen
      );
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
      return { seenBefore: res.seenBefore, version: res.version };
    }
  );

  // 18. PATCH /api/rooms/:code/loki
  app.patch<{ Params: { code: string } }>('/api/rooms/:code/loki', async (req) => {
    const { roomCode, participant } = await requireMember(
      req,
      req.params.code,
      repo,
      wsHub,
      config.tokenSecret,
      cookieSecurity
    );
    const parsed = UpdateLokiRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', undefined, parsed.error.flatten());
    }
    const res = await repo.updateLoki(roomCode, participant, parsed.data);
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
    wsHub.broadcastToRoom(roomCode, {
      type: 'activity:appended',
      payload: { event: res.activity },
    });
    return {
      lokiMode: res.lokiMode,
      lokiEpisodes: res.lokiEpisodes,
      version: res.version,
    };
  });
}
