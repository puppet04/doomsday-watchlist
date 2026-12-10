import {
  test as base,
  expect,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type ConsoleMessage,
  type Page,
} from '@playwright/test';
import { ApiClient } from './api-client';
import {
  getResolvedBaseUrl,
  spawnIsolatedServer,
  type ManagedServer,
  type SpawnServerOptions,
} from './server';
import {
  blockTmdbPosters,
  enableOfflineBackendSimulation,
  stubTmdbPostersWithValidPng,
} from './ui-helpers';
import { WsClientFactory } from './ws-client';

export interface BrowserSession {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly consoleErrors: string[];
  readonly pageErrors: Error[];
}

export interface CreateSessionOptions {
  baseUrl?: string;
  viewport?: { width: number; height: number };
  reducedMotion?: 'reduce' | 'no-preference';
  permissions?: string[];
  blockTmdbImages?: boolean;
  stubTmdbImages?: boolean;
  blockApi?: boolean;
}

export interface MultiBrowserManager {
  createSession(options?: CreateSessionOptions): Promise<BrowserSession>;
  createHostAndGuests(
    guestCount?: number,
    options?: CreateSessionOptions,
  ): Promise<{ host: BrowserSession; guests: BrowserSession[] }>;
  closeAll(): Promise<void>;
}

export interface E2EFixtures {
  api: ApiClient;
  wsFactory: WsClientFactory;
  spawnServer: (options?: SpawnServerOptions) => Promise<ManagedServer>;
  multiBrowser: MultiBrowserManager;
}

function trackManagedServer(
  server: ManagedServer,
  registry: ManagedServer[],
): ManagedServer {
  registry.push(server);

  const tracked: ManagedServer = {
    get baseUrl() {
      return server.baseUrl;
    },
    get port() {
      return server.port;
    },
    get pid() {
      return server.pid;
    },
    get databasePath() {
      return server.databasePath;
    },
    get dbDir() {
      return server.dbDir;
    },
    get health() {
      return server.health;
    },
    stop: (opts) => server.stop(opts),
    restart: async (overrides) => {
      const restarted = await server.restart(overrides);
      return trackManagedServer(restarted, registry);
    },
    getLogs: () => server.getLogs(),
  };

  return tracked;
}

function createMultiBrowserManager(
  browser: Browser,
  defaultBaseUrl: string,
): MultiBrowserManager {
  const contexts: BrowserContext[] = [];

  const createSession = async (
    options: CreateSessionOptions = {},
  ): Promise<BrowserSession> => {
    const contextOptions: BrowserContextOptions = {
      baseURL: options.baseUrl ?? defaultBaseUrl,
      locale: 'pt-BR',
      timezoneId: 'America/Sao_Paulo',
      viewport: options.viewport ?? { width: 1280, height: 800 },
      reducedMotion: options.reducedMotion,
    };

    const context = await browser.newContext(contextOptions);
    contexts.push(context);

    if (options.permissions && options.permissions.length > 0) {
      try {
        await context.grantPermissions(options.permissions, {
          origin: options.baseUrl ?? defaultBaseUrl,
        });
      } catch {
        // Ignore if a permission is unsupported on a specific Chromium version.
      }
    }

    const page = await context.newPage();
    const consoleErrors: string[] = [];
    const pageErrors: Error[] = [];

    page.on('pageerror', (err: Error) => {
      pageErrors.push(err);
    });
    page.on('console', (msg: ConsoleMessage) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    if (options.blockTmdbImages) {
      await blockTmdbPosters(page);
    } else if (options.stubTmdbImages) {
      await stubTmdbPostersWithValidPng(page);
    }

    if (options.blockApi) {
      await enableOfflineBackendSimulation(page);
    }

    return { context, page, consoleErrors, pageErrors };
  };

  return {
    createSession,
    createHostAndGuests: async (guestCount = 1, options = {}) => {
      const host = await createSession(options);
      const guests: BrowserSession[] = [];
      for (let i = 0; i < guestCount; i++) {
        guests.push(await createSession(options));
      }
      return { host, guests };
    },
    closeAll: async () => {
      const toClose = contexts.splice(0);
      await Promise.allSettled(toClose.map((ctx) => ctx.close()));
    },
  };
}

export const test = base.extend<E2EFixtures>({
  baseURL: async ({}, use) => {
    await use(getResolvedBaseUrl());
  },

  api: async ({ baseURL }, use) => {
    const resolved = baseURL ?? getResolvedBaseUrl();
    await use(new ApiClient(resolved));
  },

  wsFactory: async ({ baseURL }, use) => {
    const resolved = baseURL ?? getResolvedBaseUrl();
    const factory = new WsClientFactory(resolved);
    try {
      await use(factory);
    } finally {
      await factory.closeAll();
    }
  },

  spawnServer: async ({}, use) => {
    const spawned: ManagedServer[] = [];
    const spawnAndTrack = async (options?: SpawnServerOptions): Promise<ManagedServer> => {
      const srv = await spawnIsolatedServer(options);
      return trackManagedServer(srv, spawned);
    };

    try {
      await use(spawnAndTrack);
    } finally {
      // Stop in reverse order so the final owner of a restarted DB dir cleans it up cleanly.
      for (const srv of spawned.reverse()) {
        await srv.stop().catch(() => {});
      }
    }
  },

  multiBrowser: async ({ browser, baseURL }, use) => {
    const resolved = baseURL ?? getResolvedBaseUrl();
    const manager = createMultiBrowserManager(browser, resolved);
    try {
      await use(manager);
    } finally {
      await manager.closeAll();
    }
  },
});

export { expect };
