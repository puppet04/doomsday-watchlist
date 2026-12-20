import {
  WS_HEARTBEAT_INTERVAL_MS,
  parseWsServerEvent,
  type WsClientEvent,
  type WsServerEvent,
} from '@doomsday/shared';

export type WsConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface WsClientCallbacks {
  onStatusChange: (status: WsConnectionStatus) => void;
  onEvent: (event: WsServerEvent) => void;
  onAuthRejected: () => void;
}

export class RoomWsClient {
  private socket: WebSocket | null = null;
  private closedManually = false;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;

  constructor(
    private readonly wsUrl: string,
    private readonly roomCode: string,
    private readonly token: string,
    private readonly callbacks: WsClientCallbacks
  ) {}

  connect(): void {
    if (!this.wsUrl) return;
    this.closedManually = false;
    this.openSocket(false);
  }

  private openSocket(isReconnect: boolean): void {
    if (this.closedManually) return;
    this.callbacks.onStatusChange(isReconnect ? 'reconnecting' : 'connecting');

    const socket = new WebSocket(this.wsUrl);
    this.socket = socket;

    socket.addEventListener('open', () => {
      if (this.closedManually || this.socket !== socket) {
        socket.close();
        return;
      }
      this.reconnectAttempt = 0;
      this.callbacks.onStatusChange('connected');
      this.send({
        type: 'room:subscribe',
        payload: { roomCode: this.roomCode, token: this.token },
      });
      this.startHeartbeat();
    });

    socket.addEventListener('message', (msg) => {
      const parsed = parseWsServerEvent(msg.data);
      if (!parsed.success) return;
      if (parsed.data.type === 'room:snapshot') {
        this.send({
          type: 'time:ping',
          payload: { clientSentAt: Date.now() },
        });
      }
      this.callbacks.onEvent(parsed.data);
    });

    socket.addEventListener('close', (evt) => {
      this.stopHeartbeat();
      if (this.socket === socket) {
        this.socket = null;
      }
      if (this.closedManually) {
        this.callbacks.onStatusChange('disconnected');
        return;
      }
      if (evt.code === 4001 || evt.code === 4004) {
        this.callbacks.onStatusChange('disconnected');
        this.callbacks.onAuthRejected();
        return;
      }
      this.scheduleReconnect();
    });

    socket.addEventListener('error', () => {
      // close event handles reconnect
    });
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      this.send({ type: 'presence:heartbeat', payload: {} });
      this.send({ type: 'time:ping', payload: { clientSentAt: Date.now() } });
    }, WS_HEARTBEAT_INTERVAL_MS);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.closedManually) return;
    const delay = Math.min(15_000, 1_000 * 2 ** this.reconnectAttempt);
    this.reconnectAttempt += 1;
    this.callbacks.onStatusChange('reconnecting');
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket(true);
    }, delay);
  }

  send(event: WsClientEvent): void {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(event));
    }
  }

  reconnectNow(): void {
    if (this.closedManually || !this.wsUrl) return;
    if (
      this.socket &&
      (this.socket.readyState === WebSocket.OPEN ||
        this.socket.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempt = 0;
    this.openSocket(true);
  }

  disconnect(): void {
    this.closedManually = true;
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      try {
        this.socket.close(1000, 'Client disconnect');
      } catch {
        // ignore
      }
      this.socket = null;
    }
    this.callbacks.onStatusChange('disconnected');
  }
}
