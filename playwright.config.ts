import { defineConfig } from '@playwright/test';
import type { Build, BrowserName } from './tests/e2e/driver';

const OPTIONAL = /\.optional\.spec\.ts$/;

export default defineConfig<{ target: BrowserName; build: Build }>({
  testDir: 'tests/e2e',
  timeout: 30_000,
  workers: 1,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'chromium', use: { target: 'chromium' }, testIgnore: OPTIONAL },
    // Playwright cannot load extensions into Firefox; the shared specs drive it through WebDriver BiDi.
    // The first Firefox test also downloads geckodriver and starts a fresh profile.
    { name: 'firefox', use: { target: 'firefox' }, testMatch: /\.shared\.spec\.ts$/, timeout: 60_000 },
    // The shipping manifest, where bookmarks is an optional permission.
    { name: 'chromium-optional', use: { target: 'chromium', build: 'optional' }, testMatch: OPTIONAL },
    { name: 'firefox-optional', use: { target: 'firefox', build: 'optional' }, testMatch: OPTIONAL, timeout: 60_000 },
  ],
});
