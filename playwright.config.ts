import { defineConfig } from '@playwright/test';
import type { Build, BrowserName } from './tests/e2e/driver';

const OPTIONAL = /\.optional\.spec\.ts$/;
const SCREENS = /screens\.spec\.ts$/;

export default defineConfig<{ target: BrowserName; build: Build }>({
  testDir: 'tests/e2e',
  timeout: 30_000,
  // Each test launches its own browser and the test server is per worker, so tests can run
  // side by side. The Firefox scripts pass --workers=1 (see package.json).
  workers: 2,
  forbidOnly: !!process.env.CI,
  // Once, for the occasional slow browser start-up on CI runners.
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'chromium', use: { target: 'chromium' }, testIgnore: [OPTIONAL, SCREENS] },
    // Playwright cannot load extensions into Firefox; the shared specs drive it through WebDriver BiDi.
    // The first Firefox test starts a fresh profile, and downloads geckodriver unless
    // GECKODRIVER_PATH names one.
    { name: 'firefox', use: { target: 'firefox' }, testMatch: /\.shared\.spec\.ts$/, timeout: 60_000 },
    // The shipping manifest, where bookmarks is an optional permission.
    { name: 'chromium-optional', use: { target: 'chromium', build: 'optional' }, testMatch: OPTIONAL },
    { name: 'firefox-optional', use: { target: 'firefox', build: 'optional' }, testMatch: OPTIONAL, timeout: 60_000 },
    // Screenshot generators for manual checks; they assert nothing (pnpm test:screens).
    { name: 'screens', use: { target: 'chromium' }, testMatch: SCREENS },
  ],
});
