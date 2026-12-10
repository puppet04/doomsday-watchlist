import fs from 'node:fs';
import path from 'node:path';
import { chromium, defineConfig, type PlaywrightTestProject } from '@playwright/test';

// Pure run-id generation (zero I/O side effects during `playwright test --list`).
if (!process.env.E2E_RUN_ID) {
  process.env.E2E_RUN_ID = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function resolveChromiumExecutable(): string | undefined {
  const explicitOverride =
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || process.env.E2E_CHROME_EXECUTABLE;
  if (explicitOverride && fs.existsSync(explicitOverride)) {
    return explicitOverride;
  }

  // If Playwright's bundled Chromium exists for the installed version, let Playwright manage it directly.
  try {
    const bundled = chromium.executablePath();
    if (bundled && fs.existsSync(bundled)) {
      return undefined;
    }
  } catch {
    // Fall through to portable system/preinstalled Chromium discovery.
  }

  const candidates: string[] = [];
  const browsersDir = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (browsersDir && fs.existsSync(browsersDir)) {
    try {
      for (const entry of fs.readdirSync(browsersDir)) {
        if (entry.startsWith('chromium-')) {
          candidates.push(path.join(browsersDir, entry, 'chrome-linux64', 'chrome'));
        }
      }
    } catch {
      // Ignore unreadable PLAYWRIGHT_BROWSERS_PATH.
    }
  }

  if (process.env.CHROME_EXECUTABLE) {
    candidates.push(process.env.CHROME_EXECUTABLE);
  }
  candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser');

  return candidates.find((candidate) => fs.existsSync(candidate));
}

const chromiumLaunchArgs = [
  '--disable-dev-shm-usage',
  ...(process.env.CI || process.env.PW_NO_SANDBOX === '1' ? ['--no-sandbox'] : []),
];

const resolvedChannel = process.env.PLAYWRIGHT_CHANNEL || undefined;
const resolvedExecutablePath = resolvedChannel ? undefined : resolveChromiumExecutable();

const sharedBrowserUse: PlaywrightTestProject['use'] = {
  browserName: 'chromium',
  headless: true,
  viewport: { width: 1280, height: 800 },
  locale: 'pt-BR',
  timezoneId: 'America/Sao_Paulo',
  channel: resolvedChannel,
  launchOptions: {
    ...(resolvedExecutablePath ? { executablePath: resolvedExecutablePath } : {}),
    args: chromiumLaunchArgs,
  },
  trace: 'retain-on-failure',
  screenshot: 'only-on-failure',
};

const parsedWorkers = Number.parseInt(process.env.E2E_WORKERS ?? '', 10);
const workers = Number.isFinite(parsedWorkers) && parsedWorkers > 0
  ? parsedWorkers
  : (process.env.CI ? 2 : 4);

export default defineConfig({
  testDir: './specs',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers,
  timeout: 30_000,
  expect: {
    timeout: 8_000,
  },
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
  ],
  outputDir: 'test-results',
  globalSetup: './global-setup.ts',
  globalTeardown: './global-teardown.ts',
  projects: [
    {
      name: 'tier1',
      testMatch: /tier1\/.*\.spec\.ts/,
      use: { ...sharedBrowserUse },
    },
    {
      name: 'tier2',
      testMatch: /tier2\/.*\.spec\.ts/,
      use: { ...sharedBrowserUse },
    },
    {
      name: 'tier3',
      testMatch: /tier3\/.*\.spec\.ts/,
      use: { ...sharedBrowserUse },
    },
    {
      name: 'tier4',
      testMatch: /tier4\/.*\.spec\.ts/,
      timeout: 45_000,
      use: { ...sharedBrowserUse },
    },
  ],
});
