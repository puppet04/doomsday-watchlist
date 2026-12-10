import {
  normalizeBaseUrl,
  spawnManagedServer,
  waitForHealth,
  writeRuntimeState,
} from './helpers/server';

export default async function globalSetup(): Promise<void> {
  const externalRaw = process.env.E2E_BASE_URL;

  if (externalRaw && externalRaw.trim().length > 0) {
    const baseUrl = normalizeBaseUrl(externalRaw);
    const health = await waitForHealth(baseUrl, 10_000, { pollIntervalMs: 200 });
    writeRuntimeState({
      mode: 'external',
      baseUrl,
      pid: null,
      dbDir: null,
      databasePath: null,
      health,
    });
    process.env.E2E_RESOLVED_BASE_URL = baseUrl;
    return;
  }

  const managed = await spawnManagedServer();
  writeRuntimeState({
    mode: 'managed',
    baseUrl: managed.baseUrl,
    pid: managed.pid,
    dbDir: managed.dbDir,
    databasePath: managed.databasePath,
    health: managed.health,
  });
  process.env.E2E_RESOLVED_BASE_URL = managed.baseUrl;
}
