import type { FastifyRequest } from 'fastify';
import { sanitizeRoomCode, type Participant } from '@doomsday/shared';
import type { RoomRepository } from '../db/repository.js';
import { AppError } from '../errors.js';
import type { WsHub } from '../realtime/wsHub.js';
import { verifySessionToken } from '../services/authService.js';

export interface AuthContext {
  roomCode: string;
  participant: Participant;
}

export async function requireMember(
  req: FastifyRequest,
  rawRoomCode: string,
  repo: RoomRepository,
  wsHub: WsHub,
  tokenSecret: string
): Promise<AuthContext> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new AppError('UNAUTHORIZED');
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token, tokenSecret);
  if (!payload) {
    throw new AppError('UNAUTHORIZED');
  }

  const roomCode = sanitizeRoomCode(rawRoomCode);
  if (!roomCode || payload.roomCode !== roomCode) {
    throw new AppError('UNAUTHORIZED');
  }

  const onlineIds = wsHub.getOnlineParticipantIds(roomCode);
  const participant = await repo.getParticipantById(roomCode, payload.participantId, onlineIds);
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
  tokenSecret: string
): Promise<AuthContext> {
  const ctx = await requireMember(req, rawRoomCode, repo, wsHub, tokenSecret);
  if (!ctx.participant.isHost) {
    throw new AppError('FORBIDDEN_HOST_ONLY');
  }
  return ctx;
}
