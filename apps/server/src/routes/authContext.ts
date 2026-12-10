import type { FastifyRequest } from 'fastify';
import { sanitizeRoomCode, type Participant } from '@doomsday/shared';
import type { RoomRepository } from '../db/repository.js';
import { AppError } from '../errors.js';
import type { WsHub } from '../realtime/wsHub.js';
import { verifySessionToken } from '../services/authService.js';
import {
  getSessionCookie,
  isTrustedCookieMutationOrigin,
} from '../services/cookieService.js';

export interface AuthContext {
  roomCode: string;
  participant: Participant;
}

export interface CookieSecurityConfig {
  corsOrigin: string;
  isRender: boolean;
}

export async function requireMember(
  req: FastifyRequest,
  rawRoomCode: string,
  repo: RoomRepository,
  wsHub: WsHub,
  tokenSecret: string,
  cookieSecurity?: CookieSecurityConfig
): Promise<AuthContext> {
  const roomCode = sanitizeRoomCode(rawRoomCode);
  if (!roomCode) {
    throw new AppError('UNAUTHORIZED');
  }

  const authHeader = req.headers.authorization;
  const cookieToken = getSessionCookie(req.headers.cookie);

  let selectedParticipantId: string | null = null;

  if (authHeader !== undefined) {
    if (!authHeader.startsWith('Bearer ')) {
      throw new AppError('UNAUTHORIZED');
    }
    const bearerToken = authHeader.slice('Bearer '.length).trim();
    const bearerPayload = verifySessionToken(bearerToken, tokenSecret);
    if (!bearerPayload || bearerPayload.roomCode !== roomCode) {
      throw new AppError('UNAUTHORIZED');
    }
    if (cookieToken) {
      const cookiePayload = verifySessionToken(cookieToken, tokenSecret);
      if (
        cookiePayload &&
        cookiePayload.roomCode === roomCode &&
        cookiePayload.participantId !== bearerPayload.participantId
      ) {
        throw new AppError('UNAUTHORIZED');
      }
    }
    selectedParticipantId = bearerPayload.participantId;
  } else if (cookieToken) {
    const isSafeRead =
      req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS';
    if (!isSafeRead) {
      if (!cookieSecurity || !isTrustedCookieMutationOrigin(req, cookieSecurity)) {
        throw new AppError('UNAUTHORIZED');
      }
    }
    const cookiePayload = verifySessionToken(cookieToken, tokenSecret);
    if (!cookiePayload || cookiePayload.roomCode !== roomCode) {
      throw new AppError('UNAUTHORIZED');
    }
    selectedParticipantId = cookiePayload.participantId;
  } else {
    throw new AppError('UNAUTHORIZED');
  }

  const onlineIds = wsHub.getOnlineParticipantIds(roomCode);
  const participant = await repo.getParticipantById(roomCode, selectedParticipantId, onlineIds);
  if (!participant) {
    throw new AppError('UNAUTHORIZED');
  }

  return { roomCode, participant };
}

export async function requireHost(
  req: FastifyRequest,
  rawRoomCode: string,
  repo: RoomRepository,
  wsHub: WsHub,
  tokenSecret: string,
  cookieSecurity?: CookieSecurityConfig
): Promise<AuthContext> {
  const ctx = await requireMember(req, rawRoomCode, repo, wsHub, tokenSecret, cookieSecurity);
  if (!ctx.participant.isHost) {
    throw new AppError('FORBIDDEN_HOST_ONLY');
  }
  return ctx;
}
