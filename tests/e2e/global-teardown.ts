import fs from 'node:fs';
import {
  readRuntimeState,
  removeRuntimeState,
  stopProcess,
} from './helpers/server';

export default async function globalTeardown(): Promise<void> {
  const state = readRuntimeState();
  try {
    if (state && state.mode === 'managed') {
      if (typeof state.pid === 'number') {
        await stopProcess(state.pid, 5_000);
      }
      if (state.dbDir) {
        fs.rmSync(state.dbDir, { recursive: true, force: true });
      }
    }
  } finally {
    removeRuntimeState();
  }
}
