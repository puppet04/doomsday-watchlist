import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  ERROR_MESSAGES_PT_BR,
  WS_AUTH_TIMEOUT_MS,
  WS_CLOSE_CODES,
  WS_PRESENCE_GRACE_MS,
  WS_REACTION_LIMIT,
  parseWsClientEvent,
  type ErrorCode,
  type VotingState,
  type WsServerEvent,
} from '@doomsday/shared';
import type { RoomRepository } from '../db/repository.js';
import { verifySessionToken } from '../services/authService.js';

interface ClientConnection {
  socket: WebSocket;
  roomCode: string | null;
  participantId: string | null;
  authenticated: boolean;
  authTimer: ReturnType<typeof setTimeout>;
  messageQueue: Promise<void>;
}

export class WsHub {
  private readonly connections = new Set<ClientConnection>();
  private readonly roomSockets = new Map<string, Set<ClientConnection>>();
  private readonly graceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly reactionBuckets = new Map<string, number[]>();

  constructor(
    private readonly repo: RoomRepository,
    private readonly tokenSecret: string
  ) {}

  handleConnection(socket: WebSocket): void {
    const conn: ClientConnection = {
      socket,
      roomCode: null,
      participantId: null,
      authenticated: false,
      messageQueue: Promise.resolve(),
      authTimer: setTimeout(() => {
        if (!conn.authenticated) {
          this.sendError(socket, 'UNAUTHORIZED');
          try {
            socket.close(WS_CLOSE_CODES.UNAUTHORIZED, 'Auth timeout');
          } catch {
            socket.terminate();
          }
        }
      }, WS_AUTH_TIMEOUT_MS),
    };
    conn.authTimer.unref();
    this.connections.add(conn);

    socket.on('message', (raw) => {
      const text = typeof raw === 'string' ? raw : raw.toString('utf8');
      conn.messageQueue = conn.messageQueue
        .then(() => this.onMessage(conn, text))
        .catch(() => {});
    });

    socket.on('close', () => {
      clearTimeout(conn.authTimer);
      this.connections.delete(conn);
      if (conn.authenticated && conn.roomCode && conn.participantId) {
        this.onAuthenticatedDisconnect(conn);
      }
    });

    socket.on('error', () => {
      // handled by close
    });
  }

  private async onMessage(conn: ClientConnection, rawText: string): Promise<void> {
    const parsed = parseWsClientEvent(rawText);
    if (!parsed.success) {
      if (!conn.authenticated) {
        this.sendError(conn.socket, 'VALIDATION_ERROR');
        return;
      }
      this.sendError(conn.socket, 'VALIDATION_ERROR');
      return;
    }

    const event = parsed.data;
    if (!conn.authenticated) {
      if (event.type !== 'room:subscribe') {
        this.sendError(conn.socket, 'UNAUTHORIZED');
        try {
          conn.socket.close(WS_CLOSE_CODES.UNAUTHORIZED, 'Authentication required');
        } catch {
          conn.socket.terminate();
        }
        return;
      }

      await this.handleSubscribe(conn, event.payload.roomCode, event.payload.token);
      return;
    }

    const roomCode = conn.roomCode!;
    const participantId = conn.participantId!;

    switch (event.type) {
      case 'room:subscribe': {
        await this.handleSubscribe(conn, event.payload.roomCode, event.payload.token);
        return;
      }
      case 'time:ping': {
        this.send(conn.socket, {
          type: 'time:pong',
          payload: {
            clientSentAt: event.payload.clientSentAt,
            serverTime: Date.now(),
          },
        });
        return;
      }
      case 'presence:heartbeat': {
        await this.repo.touchParticipantLastSeen(roomCode, participantId);
        return;
      }
      case 'reaction:send': {
        const now = Date.now();
        const key = `${roomCode}:${participantId}`;
        const windowStart = now - WS_REACTION_LIMIT.windowMs;
        const recent = (this.reactionBuckets.get(key) ?? []).filter((ts) => ts > windowStart);
        if (recent.length >= WS_REACTION_LIMIT.maxCount) {
          this.reactionBuckets.set(key, recent);
          this.sendError(conn.socket, 'RATE_LIMITED');
          return;
        }
        recent.push(now);
        this.reactionBuckets.set(key, recent);

        const participant = await this.repo.getParticipantById(
          roomCode,
          participantId,
          this.getOnlineParticipantIds(roomCode)
        );
        if (!participant) {
          this.sendError(conn.socket, 'UNAUTHORIZED');
          return;
        }

        this.broadcastToRoom(roomCode, {
          type: 'reaction:burst',
          payload: {
            id: crypto.randomUUID(),
            emoji: event.payload.emoji,
            byParticipantId: participant.id,
            byName: participant.nickname,
            at: now,
          },
        });
        return;
      }
      case 'watch:pause_request': {
        const active = await this.repo.hasActiveWatchSession(roomCode);
        if (!active) {
          this.sendError(conn.socket, 'WATCH_SESSION_NOT_ACTIVE');
          return;
        }
        const participant = await this.repo.getParticipantById(
          roomCode,
          participantId,
          this.getOnlineParticipantIds(roomCode)
        );
        if (!participant) {
          this.sendError(conn.socket, 'UNAUTHORIZED');
          return;
        }

        this.broadcastToRoom(roomCode, {
          type: 'watch_session:pause_requested',
          payload: {
            byParticipantId: participant.id,
            byName: participant.nickname,
            ...(event.payload.reason ? { reason: event.payload.reason } : {}),
            at: Date.now(),
          },
        });
        return;
      }
      case 'spotlight:update': {
        const participant = await this.repo.getParticipantById(
          roomCode,
          participantId,
          this.getOnlineParticipantIds(roomCode)
        );
        if (!participant) {
          this.sendError(conn.socket, 'UNAUTHORIZED');
          return;
        }
        if (!participant.isHost) {
          this.sendError(conn.socket, 'FORBIDDEN_HOST_ONLY');
          return;
        }
        try {
          const updated = await this.repo.updateSpotlight(roomCode, participantId, event.payload);
          this.broadcastToRoom(roomCode, {
            type: 'spotlight:updated',
            payload: updated,
          });
        } catch (err) {
          const code = (err as { code?: ErrorCode }).code ?? 'VALIDATION_ERROR';
          this.sendError(conn.socket, code);
        }
        return;
      }
    }
  }

  private async handleSubscribe(
    conn: ClientConnection,
    roomCode: string,
    token: string
  ): Promise<void> {
    const tokenPayload = verifySessionToken(token, this.tokenSecret);
    if (!tokenPayload || tokenPayload.roomCode !== roomCode) {
      this.sendError(conn.socket, 'UNAUTHORIZED');
      try {
        conn.socket.close(WS_CLOSE_CODES.UNAUTHORIZED, 'Invalid session token');
      } catch {
        conn.socket.terminate();
      }
      return;
    }

    const online = this.getOnlineParticipantIds(roomCode);
    const participant = await this.repo.getParticipantById(
      roomCode,
      tokenPayload.participantId,
      online
    );
    if (!participant) {
      this.sendError(conn.socket, 'UNAUTHORIZED');
      try {
        conn.socket.close(WS_CLOSE_CODES.UNAUTHORIZED, 'Participant not found');
      } catch {
        conn.socket.terminate();
      }
      return;
    }

    clearTimeout(conn.authTimer);
    conn.authenticated = true;
    conn.roomCode = roomCode;
    conn.participantId = participant.id;

    let set = this.roomSockets.get(roomCode);
    if (!set) {
      set = new Set();
      this.roomSockets.set(roomCode, set);
    }
    set.add(conn);

    // Cancel any pending disconnect grace timer for this participant
    const graceKey = `${roomCode}:${participant.id}`;
    const existingGrace = this.graceTimers.get(graceKey);
    if (existingGrace) {
      clearTimeout(existingGrace);
      this.graceTimers.delete(graceKey);
    }

    await this.repo.touchParticipantLastSeen(roomCode, participant.id);

    const updatedOnline = this.getOnlineParticipantIds(roomCode);
    const snapshot = await this.repo.getSnapshot(
      roomCode,
      participant.id,
      updatedOnline
    );

    this.send(conn.socket, {
      type: 'room:snapshot',
      payload: {
        room: snapshot,
        serverTime: Date.now(),
      },
    });

    await this.broadcastPresence(roomCode);
  }

  private onAuthenticatedDisconnect(conn: ClientConnection): void {
    const roomCode = conn.roomCode!;
    const participantId = conn.participantId!;
    const set = this.roomSockets.get(roomCode);
    if (set) {
      set.delete(conn);
      if (set.size === 0) {
        this.roomSockets.delete(roomCode);
      }
    }

    // Only start grace timer if participant has no remaining active sockets in this room
    const stillHasSocket = this.hasActiveSocket(roomCode, participantId);
    if (stillHasSocket) {
      return;
    }

    const graceKey = `${roomCode}:${participantId}`;
    const existing = this.graceTimers.get(graceKey);
    if (existing) {
      clearTimeout(existing);
    }

    const timer = setTimeout(() => {
      this.graceTimers.delete(graceKey);
      void this.broadcastPresence(roomCode).catch(() => {});
    }, WS_PRESENCE_GRACE_MS);
    timer.unref();
    this.graceTimers.set(graceKey, timer);
  }

  private hasActiveSocket(roomCode: string, participantId: string): boolean {
    const set = this.roomSockets.get(roomCode);
    if (!set) return false;
    for (const conn of set) {
      if (conn.participantId === participantId && conn.socket.readyState === conn.socket.OPEN) {
        return true;
      }
    }
    return false;
  }

  getOnlineParticipantIds(roomCode: string): Set<string> {
    const ids = new Set<string>();
    const set = this.roomSockets.get(roomCode);
    if (set) {
      for (const conn of set) {
        if (conn.participantId && conn.socket.readyState === conn.socket.OPEN) {
          ids.add(conn.participantId);
        }
      }
    }
    // Include participants currently inside the 10s disconnect grace window
    const prefix = `${roomCode}:`;
    for (const graceKey of this.graceTimers.keys()) {
      if (graceKey.startsWith(prefix)) {
        ids.add(graceKey.slice(prefix.length));
      }
    }
    return ids;
  }

  getOnlineCount(roomCode: string): number {
    return this.getOnlineParticipantIds(roomCode).size;
  }

  async broadcastPresence(roomCode: string): Promise<void> {
    const set = this.roomSockets.get(roomCode);
    if (!set || set.size === 0) return;
    try {
      const participants = await this.repo.listParticipants(
        roomCode,
        this.getOnlineParticipantIds(roomCode)
      );
      this.broadcastToRoom(roomCode, {
        type: 'presence:updated',
        payload: { participants },
      });
    } catch {
      // Room might not exist anymore
    }
  }

  broadcastToRoom(roomCode: string, event: WsServerEvent): void {
    const set = this.roomSockets.get(roomCode);
    if (!set || set.size === 0) return;
    const raw = JSON.stringify(event);
    for (const conn of set) {
      if (conn.socket.readyState === conn.socket.OPEN) {
        conn.socket.send(raw);
      }
    }
  }

  async broadcastVotingUpdated(
    roomCode: string,
    version: number,
    buildForViewer: (viewerId: string | null) => Promise<VotingState>
  ): Promise<void> {
    const set = this.roomSockets.get(roomCode);
    if (!set || set.size === 0) return;

    await Promise.all(
      Array.from(set).map(async (conn) => {
        if (conn.socket.readyState !== conn.socket.OPEN) return;
        const voting = await buildForViewer(conn.participantId);
        this.send(conn.socket, {
          type: 'voting:updated',
          payload: { voting, version },
        });
      })
    );
  }

  async broadcastTiebreakDraw(
    roomCode: string,
    candidates: string[],
    winnerMovieId: string,
    version: number,
    buildForViewer: (viewerId: string | null) => Promise<VotingState>
  ): Promise<void> {
    const set = this.roomSockets.get(roomCode);
    if (!set || set.size === 0) return;

    await Promise.all(
      Array.from(set).map(async (conn) => {
        if (conn.socket.readyState !== conn.socket.OPEN) return;
        const voting = await buildForViewer(conn.participantId);
        this.send(conn.socket, {
          type: 'voting:tiebreak_draw',
          payload: {
            candidates,
            winnerMovieId,
            voting,
            version,
          },
        });
      })
    );
  }

  private send(socket: WebSocket, event: WsServerEvent): void {
    if (socket.readyState === socket.OPEN) {
      socket.send(JSON.stringify(event));
    }
  }

  private sendError(socket: WebSocket, code: ErrorCode, message?: string): void {
    this.send(socket, {
      type: 'error',
      payload: {
        code,
        message: message ?? ERROR_MESSAGES_PT_BR[code],
      },
    });
  }

  close(): void {
    for (const timer of this.graceTimers.values()) {
      clearTimeout(timer);
    }
    this.graceTimers.clear();
    for (const conn of this.connections) {
      clearTimeout(conn.authTimer);
      try {
        conn.socket.close(1001, 'Server shutting down');
      } catch {
        conn.socket.terminate();
      }
    }
    this.connections.clear();
    this.roomSockets.clear();
  }
}
