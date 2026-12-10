import WebSocket, { type RawData } from 'ws';
import type {
  ClientWsEventType,
  ClientWsPayloadMap,
  ServerWsEventType,
  ServerWsPayloadMap,
} from './types';

export interface WsReceivedEvent<T = unknown> {
  type: string;
  payload: T;
  receivedAt: number;
  index: number;
}

export interface WsCloseInfo {
  code: number;
  reason: string;
  closedAt: number;
}

export interface WsConnectOptions {
  baseUrl?: string;
  connectTimeoutMs?: number;
  query?: string;
}

interface PendingWaiter {
  type: string;
  predicate?: (payload: unknown) => boolean;
  fromIndex: number;
  resolve: (evt: WsReceivedEvent<unknown>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export function toWsUrl(baseUrl: string, query?: string): string {
  const parsed = new URL(baseUrl);
  parsed.protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
  parsed.pathname = '/ws';
  parsed.search = query ? (query.startsWith('?') ? query : `?${query}`) : '';
  return parsed.toString();
}

export class WsTestClient {
  readonly url: string;
  private readonly socket: WebSocket;
  private readonly events: WsReceivedEvent<unknown>[] = [];
  private readonly waiters = new Set<PendingWaiter>();
  private closeInfo: WsCloseInfo | null = null;
  private readonly closeResolvers: Array<(info: WsCloseInfo) => void> = [];
  private readonly errors: Error[] = [];
  private nextUnconsumedIndex = 0;

  private constructor(url: string, socket: WebSocket) {
    this.url = url;
    this.socket = socket;

    this.socket.on('message', (data: RawData) => {
      const text = typeof data === 'string' ? data : data.toString('utf8');
      let parsed: { type?: unknown; payload?: unknown };
      try {
        parsed = JSON.parse(text) as { type?: unknown; payload?: unknown };
      } catch {
        return;
      }
      if (typeof parsed.type !== 'string') return;

      const event: WsReceivedEvent<unknown> = {
        type: parsed.type,
        payload: parsed.payload,
        receivedAt: Date.now(),
        index: this.events.length,
      };
      this.events.push(event);

      for (const waiter of Array.from(this.waiters)) {
        if (event.index < waiter.fromIndex) continue;
        if (event.type !== waiter.type) continue;
        if (waiter.predicate && !waiter.predicate(event.payload)) continue;

        clearTimeout(waiter.timer);
        this.waiters.delete(waiter);
        this.nextUnconsumedIndex = Math.max(this.nextUnconsumedIndex, event.index + 1);
        waiter.resolve(event);
      }
    });

    this.socket.on('error', (err: Error) => {
      this.errors.push(err);
    });

    this.socket.on('close', (code: number, reasonBuf: Buffer) => {
      const info: WsCloseInfo = {
        code,
        reason: reasonBuf.toString('utf8'),
        closedAt: Date.now(),
      };
      this.closeInfo = info;

      for (const resolveClose of this.closeResolvers.splice(0)) {
        resolveClose(info);
      }
    });
  }

  /**
   * Connects raw WebSocket to /ws WITHOUT auto-sending room:subscribe
   * so tests can explicitly verify the 5s unauthenticated 4001 close contract.
   */
  static connect(baseUrl: string, opts: WsConnectOptions = {}): Promise<WsTestClient> {
    const wsUrl = toWsUrl(opts.baseUrl ?? baseUrl, opts.query);
    const timeoutMs = opts.connectTimeoutMs ?? 5_000;

    return new Promise<WsTestClient>((resolve, reject) => {
      const socket = new WebSocket(wsUrl);
      let settled = false;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        socket.terminate();
        reject(new Error(`Timed out after ${timeoutMs}ms connecting WebSocket to ${wsUrl}`));
      }, timeoutMs);
      timer.unref();

      socket.once('open', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(new WsTestClient(wsUrl, socket));
      });

      socket.once('error', (err: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(`WebSocket connection error (${wsUrl}): ${err.message}`));
      });

      socket.once('close', (code: number, reason: Buffer) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(
          new Error(
            `WebSocket closed before opening (${wsUrl}): code=${code}, reason="${reason.toString('utf8')}"`,
          ),
        );
      });
    });
  }

  isOpen(): boolean {
    return this.socket.readyState === WebSocket.OPEN;
  }

  getCloseInfo(): WsCloseInfo | null {
    return this.closeInfo;
  }

  mark(): number {
    return this.events.length;
  }

  getEvents(fromIndex = 0): WsReceivedEvent<unknown>[] {
    return this.events.slice(fromIndex);
  }

  send<K extends ClientWsEventType>(type: K, payload: ClientWsPayloadMap[K]): void {
    this.socket.send(JSON.stringify({ type, payload }));
  }

  sendRaw(rawText: string): void {
    this.socket.send(rawText);
  }

  async subscribe(
    roomCode: string,
    token: string,
    timeoutMs = 5_000,
  ): Promise<WsReceivedEvent<ServerWsPayloadMap['room:snapshot']>> {
    const cursor = this.mark();
    this.send('room:subscribe', { roomCode, token });

    const snapshotPromise = this.waitForEvent('room:snapshot', undefined, timeoutMs, {
      fromIndex: cursor,
    });
    const errorPromise = this.waitForEvent('error', undefined, timeoutMs, {
      fromIndex: cursor,
    }).then((errEvt) => {
      throw new Error(
        `room:subscribe rejected with WS error: ${errEvt.payload.code} - ${errEvt.payload.message}`,
      );
    });
    const closePromise = this.waitForClose(timeoutMs).then((info) => {
      throw new Error(
        `room:subscribe failed: socket closed with code=${info.code}, reason="${info.reason}"`,
      );
    });

    // Attach silent catches to avoid unhandled rejections for losing race branches.
    snapshotPromise.catch(() => {});
    errorPromise.catch(() => {});
    closePromise.catch(() => {});

    return Promise.race([snapshotPromise, errorPromise, closePromise]);
  }

  waitForEvent<K extends ServerWsEventType>(
    type: K,
    predicate?: (payload: ServerWsPayloadMap[K]) => boolean,
    timeoutMs = 5_000,
    opts?: { fromIndex?: number },
  ): Promise<WsReceivedEvent<ServerWsPayloadMap[K]>> {
    const startIdx = opts?.fromIndex ?? this.nextUnconsumedIndex;

    // Scan buffered events first to prevent race conditions.
    for (let i = startIdx; i < this.events.length; i++) {
      const evt = this.events[i];
      if (!evt || evt.type !== type) continue;
      if (predicate && !predicate(evt.payload as ServerWsPayloadMap[K])) continue;
      this.nextUnconsumedIndex = Math.max(this.nextUnconsumedIndex, evt.index + 1);
      return Promise.resolve(evt as WsReceivedEvent<ServerWsPayloadMap[K]>);
    }

    return new Promise<WsReceivedEvent<ServerWsPayloadMap[K]>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(waiter);
        const recent = this.events
          .slice(startIdx)
          .map((e) => `#${e.index}:${e.type}@${e.receivedAt}`)
          .join(', ');
        reject(
          new Error(
            `Timed out after ${timeoutMs}ms waiting for WS event "${type}" (fromIndex=${startIdx}, open=${this.isOpen()}, close=${JSON.stringify(this.closeInfo)}, received=[${recent}])`,
          ),
        );
      }, timeoutMs);
      timer.unref();

      const waiter: PendingWaiter = {
        type,
        predicate: predicate as ((payload: unknown) => boolean) | undefined,
        fromIndex: startIdx,
        resolve: resolve as (evt: WsReceivedEvent<unknown>) => void,
        reject,
        timer,
      };
      this.waiters.add(waiter);
    });
  }

  async collectEvents<K extends ServerWsEventType>(
    type: K,
    durationMs: number,
    opts?: { fromIndex?: number },
  ): Promise<Array<WsReceivedEvent<ServerWsPayloadMap[K]>>> {
    const startIdx = opts?.fromIndex ?? this.mark();
    await new Promise((r) => setTimeout(r, durationMs));
    return this.events
      .slice(startIdx)
      .filter((e) => e.type === type) as Array<WsReceivedEvent<ServerWsPayloadMap[K]>>;
  }

  waitForClose(timeoutMs = 7_500): Promise<WsCloseInfo> {
    if (this.closeInfo) {
      return Promise.resolve(this.closeInfo);
    }
    return new Promise<WsCloseInfo>((resolve, reject) => {
      let settled = false;
      const onClose = (info: WsCloseInfo): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(info);
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        const idx = this.closeResolvers.indexOf(onClose);
        if (idx >= 0) this.closeResolvers.splice(idx, 1);
        reject(
          new Error(
            `Timed out after ${timeoutMs}ms waiting for WS close (readyState=${this.socket.readyState}, errors=${this.errors.length})`,
          ),
        );
      }, timeoutMs);
      timer.unref();
      this.closeResolvers.push(onClose);
    });
  }

  async close(code = 1000, reason = 'e2e cleanup'): Promise<void> {
    if (this.closeInfo || this.socket.readyState === WebSocket.CLOSED) return;
    try {
      this.socket.close(code, reason);
    } catch {
      this.socket.terminate();
      return;
    }

    await new Promise<void>((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        this.socket.terminate();
        resolve();
      }, 1_000);
      timer.unref();

      if (this.closeInfo || this.socket.readyState === WebSocket.CLOSED) {
        done();
      } else {
        this.socket.once('close', done);
      }
    });
  }

  terminate(): void {
    this.socket.terminate();
  }
}

export class WsClientFactory {
  private readonly defaultBaseUrl: string;
  private readonly clients: WsTestClient[] = [];

  constructor(defaultBaseUrl: string) {
    this.defaultBaseUrl = defaultBaseUrl;
  }

  async connect(opts: WsConnectOptions = {}): Promise<WsTestClient> {
    const client = await WsTestClient.connect(opts.baseUrl ?? this.defaultBaseUrl, opts);
    this.clients.push(client);
    return client;
  }

  async connectAndSubscribe(
    roomCode: string,
    token: string,
    opts: WsConnectOptions & { subscribeTimeoutMs?: number } = {},
  ): Promise<{
    ws: WsTestClient;
    snapshot: WsReceivedEvent<ServerWsPayloadMap['room:snapshot']>;
  }> {
    const ws = await this.connect(opts);
    const snapshot = await ws.subscribe(roomCode, token, opts.subscribeTimeoutMs ?? 5_000);
    return { ws, snapshot };
  }

  async closeAll(): Promise<void> {
    const list = this.clients.splice(0);
    await Promise.allSettled(list.map((c) => c.close()));
  }
}
