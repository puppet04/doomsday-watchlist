import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  ERROR_MESSAGES_PT_BR,
  STREAM_MAX_VIEWERS,
  WS_AUTH_TIMEOUT_MS,
  WS_CLOSE_CODES,
  WS_PRESENCE_GRACE_MS,
  WS_REACTION_LIMIT,
  parseWsClientEvent,
  type ErrorCode,
  type StreamQuality,
  type StreamState,
  type VotingState,
  type WsServerEvent,
} from '@doomsday/shared';
import type { RoomRepository } from '../db/repository.js';
import { verifySessionToken } from '../services/authService.js';

interface ClientConnection {
  socket: WebSocket;
  roomCode: string | null;
  participantId: string | null;
  nickname: string | null;
  authenticated: boolean;
  authTimer: ReturnType<typeof setTimeout>;
  messageQueue: Promise<void>;
}

interface ActiveRoomStream {
  streamId: string;
  hostParticipantId: string;
  hostName: string;
  quality: StreamQuality;
  hasAudio: boolean;
  startedAt: number;
  viewerIds: Set<string>;
}

export class WsHub {
  private readonly connections = new Set<ClientConnection>();
  private readonly roomSockets = new Map<string, Set<ClientConnection>>();
  private readonly graceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly reactionBuckets = new Map<string, number[]>();
  private readonly activeStreams = new Map<string, ActiveRoomStream>();

  constructor(
    private readonly repo: RoomRepository,
    private readonly tokenSecret: string
  ) {}

  handleConnection(socket: WebSocket): void {
    const conn: ClientConnection = {
      socket,
      roomCode: null,
      participantId: null,
      nickname: null,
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
        if (!this.reactionBuckets.has(key) && this.reactionBuckets.size >= 4096) {
          const oldestKey = this.reactionBuckets.keys().next().value;
          if (oldestKey !== undefined) {
            this.reactionBuckets.delete(oldestKey);
          }
        }
        this.reactionBuckets.set(key, recent);

        let senderName = conn.nickname;
        if (!senderName) {
          const participant = await this.repo.getParticipantById(
            roomCode,
            participantId,
            this.getOnlineParticipantIds(roomCode)
          );
          if (!participant) {
            this.sendError(conn.socket, 'UNAUTHORIZED');
            return;
          }
          senderName = participant.nickname;
          conn.nickname = senderName;
        }

        this.broadcastToRoom(roomCode, {
          type: 'reaction:burst',
          payload: {
            id: crypto.randomUUID(),
            emoji: event.payload.emoji,
            byParticipantId: participantId,
            byName: senderName,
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
      case 'stream:start': {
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
        const existingStream = this.activeStreams.get(roomCode);
        if (existingStream && existingStream.hostParticipantId !== participantId) {
          this.sendError(
            conn.socket,
            'VALIDATION_ERROR',
            `${existingStream.hostName} já está transmitindo a tela nesta sala.`
          );
          return;
        }
        const nextStream: ActiveRoomStream = {
          streamId: crypto.randomUUID(),
          hostParticipantId: participant.id,
          hostName: participant.nickname,
          quality: event.payload.quality,
          hasAudio: event.payload.hasAudio,
          startedAt: Date.now(),
          viewerIds: new Set(),
        };
        this.activeStreams.set(roomCode, nextStream);
        this.broadcastToRoom(roomCode, {
          type: 'stream:state',
          payload: { stream: this.buildStreamState(nextStream) },
        });
        return;
      }
      case 'stream:stop': {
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
        if (this.activeStreams.delete(roomCode)) {
          this.broadcastToRoom(roomCode, {
            type: 'stream:state',
            payload: { stream: this.buildStreamState(undefined) },
          });
        }
        return;
      }
      case 'stream:join': {
        const stream = this.activeStreams.get(roomCode);
        if (!stream) {
          this.sendError(conn.socket, 'VALIDATION_ERROR', 'Nenhuma transmissão ativa nesta sala.');
          return;
        }
        if (stream.hostParticipantId === participantId) {
          return;
        }
        if (!stream.viewerIds.has(participantId) && stream.viewerIds.size >= STREAM_MAX_VIEWERS) {
          this.sendError(
            conn.socket,
            'RATE_LIMITED',
            'A transmissão atingiu o limite recomendado de 6 espectadores simultâneos (modo P2P).'
          );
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
        stream.viewerIds.add(participantId);
        this.sendToParticipant(roomCode, stream.hostParticipantId, {
          type: 'stream:viewer_joined',
          payload: {
            streamId: stream.streamId,
            viewerId: participantId,
            viewerName: participant.nickname,
          },
        });
        this.broadcastToRoom(roomCode, {
          type: 'stream:state',
          payload: { stream: this.buildStreamState(stream) },
        });
        return;
      }
      case 'stream:leave': {
        const stream = this.activeStreams.get(roomCode);
        if (stream && stream.viewerIds.delete(participantId)) {
          this.sendToParticipant(roomCode, stream.hostParticipantId, {
            type: 'stream:viewer_left',
            payload: { streamId: stream.streamId, viewerId: participantId },
          });
          this.broadcastToRoom(roomCode, {
            type: 'stream:state',
            payload: { stream: this.buildStreamState(stream) },
          });
        }
        return;
      }
      case 'stream:signal': {
        const stream = this.activeStreams.get(roomCode);
        if (!stream || stream.streamId !== event.payload.streamId) {
          this.sendError(conn.socket, 'VALIDATION_ERROR', 'Transmissão encerrada ou inválida.');
          return;
        }
        const { targetParticipantId, signal } = event.payload;
        if (signal.kind === 'offer') {
          if (participantId !== stream.hostParticipantId) {
            this.sendError(conn.socket, 'FORBIDDEN_HOST_ONLY');
            return;
          }
          if (!stream.viewerIds.has(targetParticipantId)) {
            this.sendError(conn.socket, 'UNAUTHORIZED');
            return;
          }
        } else if (signal.kind === 'answer') {
          if (
            !stream.viewerIds.has(participantId) ||
            targetParticipantId !== stream.hostParticipantId
          ) {
            this.sendError(conn.socket, 'UNAUTHORIZED');
            return;
          }
        } else {
          const hostToViewer =
            participantId === stream.hostParticipantId &&
            stream.viewerIds.has(targetParticipantId);
          const viewerToHost =
            stream.viewerIds.has(participantId) &&
            targetParticipantId === stream.hostParticipantId;
          if (!hostToViewer && !viewerToHost) {
            this.sendError(conn.socket, 'UNAUTHORIZED');
            return;
          }
        }
        this.sendToParticipant(roomCode, targetParticipantId, {
          type: 'stream:signal',
          payload: {
            fromParticipantId: participantId,
            streamId: stream.streamId,
            signal,
          },
        });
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
    if (
      conn.authenticated &&
      conn.roomCode &&
      conn.participantId &&
      (conn.roomCode !== roomCode || conn.participantId !== participant.id)
    ) {
      this.detachFromCurrentRoom(conn);
    }

    conn.authenticated = true;
    conn.roomCode = roomCode;
    conn.participantId = participant.id;
    conn.nickname = participant.nickname;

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

    const activeStream = this.activeStreams.get(roomCode);
    if (activeStream) {
      this.send(conn.socket, {
        type: 'stream:state',
        payload: { stream: this.buildStreamState(activeStream) },
      });
    }

    await this.broadcastPresence(roomCode);
  }

  updateParticipantNickname(roomCode: string, participantId: string, nickname: string): void {
    const set = this.roomSockets.get(roomCode);
    if (!set) return;
    for (const conn of set) {
      if (conn.participantId === participantId) {
        conn.nickname = nickname;
      }
    }
  }

  private detachFromCurrentRoom(conn: ClientConnection): void {
    const prevRoom = conn.roomCode;
    const prevParticipantId = conn.participantId;
    if (!prevRoom || !prevParticipantId) return;

    const prevSet = this.roomSockets.get(prevRoom);
    if (prevSet) {
      prevSet.delete(conn);
      if (prevSet.size === 0) {
        this.roomSockets.delete(prevRoom);
      }
    }

    conn.roomCode = null;
    conn.participantId = null;
    conn.authenticated = false;

    if (!this.hasActiveSocket(prevRoom, prevParticipantId)) {
      this.cleanupStreamParticipation(prevRoom, prevParticipantId);
      void this.broadcastPresence(prevRoom).catch(() => {});
    }
  }

  private cleanupStreamParticipation(roomCode: string, participantId: string): void {
    const activeStream = this.activeStreams.get(roomCode);
    if (!activeStream) return;
    if (activeStream.hostParticipantId === participantId) {
      this.activeStreams.delete(roomCode);
      this.broadcastToRoom(roomCode, {
        type: 'stream:state',
        payload: { stream: this.buildStreamState(undefined) },
      });
    } else if (activeStream.viewerIds.delete(participantId)) {
      this.sendToParticipant(roomCode, activeStream.hostParticipantId, {
        type: 'stream:viewer_left',
        payload: { streamId: activeStream.streamId, viewerId: participantId },
      });
      this.broadcastToRoom(roomCode, {
        type: 'stream:state',
        payload: { stream: this.buildStreamState(activeStream) },
      });
    }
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

    // Only cleanup/start grace timer if participant has no remaining active sockets in this room
    const stillHasSocket = this.hasActiveSocket(roomCode, participantId);
    if (stillHasSocket) {
      return;
    }

    this.cleanupStreamParticipation(roomCode, participantId);

    const graceKey = `${roomCode}:${participantId}`;
    const existing = this.graceTimers.get(graceKey);
    if (existing) {
      clearTimeout(existing);
    }

    const timer = setTimeout(() => {
      this.graceTimers.delete(graceKey);
      this.reactionBuckets.delete(graceKey);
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

  stopStreamIfHost(roomCode: string, participantId: string): void {
    const active = this.activeStreams.get(roomCode);
    if (!active || active.hostParticipantId !== participantId) return;
    this.activeStreams.delete(roomCode);
    this.broadcastToRoom(roomCode, {
      type: 'stream:state',
      payload: { stream: this.buildStreamState(undefined) },
    });
  }

  private buildStreamState(stream: ActiveRoomStream | undefined): StreamState {
    if (!stream) {
      return {
        active: false,
        streamId: null,
        hostParticipantId: null,
        hostName: null,
        quality: '720p30',
        hasAudio: false,
        viewerCount: 0,
        maxViewers: STREAM_MAX_VIEWERS,
        startedAt: null,
      };
    }
    return {
      active: true,
      streamId: stream.streamId,
      hostParticipantId: stream.hostParticipantId,
      hostName: stream.hostName,
      quality: stream.quality,
      hasAudio: stream.hasAudio,
      viewerCount: stream.viewerIds.size,
      maxViewers: STREAM_MAX_VIEWERS,
      startedAt: stream.startedAt,
    };
  }

  private sendToParticipant(
    roomCode: string,
    participantId: string,
    event: WsServerEvent
  ): boolean {
    const set = this.roomSockets.get(roomCode);
    if (!set || set.size === 0) return false;
    let delivered = false;
    for (const conn of set) {
      if (conn.participantId === participantId && conn.socket.readyState === conn.socket.OPEN) {
        this.send(conn.socket, event);
        delivered = true;
      }
    }
    return delivered;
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
    this.activeStreams.clear();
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
