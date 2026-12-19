import { test as base, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { bufferLines, chromiumDriver, editorReady, firefoxDriver, launchChromium, typeKeys, windowLayout, type BrowserName, type Build, type Driver } from './driver';

interface Fixtures {
  context: BrowserContext;
  sw: Worker;
  extensionId: string;
  site: string;
  /** Paths the test server was asked for during this test. */
  requests: string[];
  /** Opens a test page with the given title and returns it. */
  openTab: (title: string) => Promise<Page>;
  /** Opens the manager as a normal tab in the same window. */
  openManager: () => Promise<Page>;
  /** The browser behind the shared specs, picked by the project's `target` option. */
  driver: Driver;
  target: BrowserName;
  build: Build;
  /**
   * Console errors and uncaught exceptions of the extension's pages and service worker. The
   * test fails if any are left at its end; a test that expects one removes it.
   */
  consoleErrors: string[];
}

export interface TabInfo {
  id: number;
  title: string;
  url: string;
  pinned: boolean;
  groupId: number;
  group?: { title: string; color: string; collapsed: boolean };
}

let server: Server;
let port = 0;
const requested: string[] = [];

export const test = base.extend<Fixtures, { serverPort: number }>({
  serverPort: [
    async ({}, use) => {
      server = createServer((req, res) => {
        requested.push(req.url ?? '/');
        const title = decodeURIComponent((req.url ?? '/').slice(1)) || 'Home';
        res.setHeader('content-type', 'text/html');
        res.end(`<!doctype html><title>${title}</title><h1>${title}</h1>`);
      });
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
      port = (server.address() as { port: number }).port;
      await use(port);
      server.close();
    },
    { scope: 'worker' },
  ],
  site: async ({ serverPort }, use) => use(`http://127.0.0.1:${serverPort}`),
  requests: async ({}, use) => {
    requested.length = 0;
    await use(requested);
  },
  target: ['chromium', { option: true }],
  build: ['test', { option: true }],
  driver: async ({ target, build, site }, use) => {
    const driver = await (target === 'firefox' ? firefoxDriver : chromiumDriver)(site, build);
    await use(driver);
    await driver.close();
  },
  consoleErrors: async ({}, use) => use([]),
  context: async ({ consoleErrors }, use) => {
    const context = await launchChromium();
    const extension = (url: string | undefined) => !!url?.startsWith('chrome-extension://');
    context.on('console', (m) => {
      if (m.type() === 'error' && extension(m.location().url)) consoleErrors.push(`${m.location().url}: ${m.text()}`);
    });
    context.on('weberror', (e) => {
      if (extension(e.page()?.url())) consoleErrors.push(`${e.page()!.url()}: ${e.error().message}`);
    });
    await use(context);
    await context.close();
    expect(consoleErrors, 'console errors or uncaught exceptions in extension pages').toEqual([]);
  },
  sw: async ({ context }, use) => {
    let [sw] = context.serviceWorkers();
    sw ??= await context.waitForEvent('serviceworker');
    // First-run help would cover the editor in every test.
    await sw.evaluate(() => chrome.storage.local.set({ settings: { seenHelp: true } }));
    await use(sw);
  },
  extensionId: async ({ sw }, use) => use(sw.url().split('/')[2]!),
  openTab: async ({ context, site }, use) => {
    await use(async (title) => {
      const page = await context.newPage();
      await page.goto(`${site}/${encodeURIComponent(title)}`);
      return page;
    });
  },
  openManager: async ({ context, extensionId }, use) => {
    await use(async () => {
      const page = await context.newPage();
      await page.goto(`chrome-extension://${extensionId}/manager.html`);
      await page.waitForFunction(editorReady);
      return page;
    });
  },
});

export const expect = test.expect;

export async function tabs(sw: Worker): Promise<TabInfo[]> {
  return sw.evaluate(async () => {
    const all = await chrome.tabs.query({ currentWindow: undefined });
    const groups = await chrome.tabGroups.query({});
    return all
      .sort((a, b) => a.windowId - b.windowId || a.index - b.index)
      .map((t) => {
        const g = groups.find((x) => x.id === t.groupId);
        return {
          id: t.id!,
          title: t.title ?? '',
          url: t.url ?? '',
          pinned: t.pinned,
          groupId: t.groupId,
          group: g && { title: g.title ?? '', color: g.color, collapsed: g.collapsed },
        };
      });
  });
}

/** Titles of the open pages (not extension pages), in tab order, with the group name in brackets. */
export function layout(sw: Worker): Promise<string[]> {
  return sw.evaluate(windowLayout, {});
}

export async function group(sw: Worker, titles: string[], title: string, color = 'blue') {
  await sw.evaluate(
    async ({ titles, title, color }) => {
      const all = await chrome.tabs.query({});
      const ids = all.filter((t) => titles.includes(t.title ?? '')).map((t) => t.id!);
      const gid = await chrome.tabs.group({ tabIds: ids as [number, ...number[]] });
      await chrome.tabGroups.update(gid, { title, color: color as chrome.tabGroups.Color });
    },
    { titles, title, color },
  );
}

/** Types Vim keys into the editor; see `typeKeys`. */
export const keys = typeKeys;

/** Buffer lines as shown, with the URL after a tab character where shown. */
export function bufferText(page: Page): Promise<string[]> {
  return page.evaluate(bufferLines);
}

/** Opens the popup through the background script, as the shortcut does. */
export async function openPopup(context: BrowserContext, sw: Worker, fromTitle?: string): Promise<Page> {
  await setSettings(sw, { openIn: 'popup' });
  const opened = context.waitForEvent('page', (p) => p.url().includes('manager.html?window='));
  await triggerShortcut(sw, fromTitle);
  const page = await opened;
  await page.waitForFunction(editorReady);
  return page;
}

/** Calls what the shortcut calls, from the window of the tab with the given title. */
export async function triggerShortcut(sw: Worker, fromTitle?: string) {
  await sw.evaluate(async (title) => {
    const tabs = await chrome.tabs.query(title ? { title } : { url: 'http://127.0.0.1/*' });
    await globalThis.openManager(tabs[0]!.windowId);
  }, fromTitle);
}

export async function setSettings(sw: Worker, settings: Record<string, unknown>) {
  await sw.evaluate(async (changes) => {
    const current = (await chrome.storage.local.get('settings')).settings ?? {};
    await chrome.storage.local.set({ settings: { ...current, ...changes } });
  }, settings);
}

/** Opens the editor the way the shortcut does in tab mode, from the tab with the given title. */
export async function openEditorTab(context: BrowserContext, sw: Worker, fromTitle?: string): Promise<Page> {
  const opened = context.waitForEvent('page', (p) => p.url().includes('manager.html'));
  await triggerShortcut(sw, fromTitle);
  const page = await opened;
  await page.waitForFunction(editorReady);
  return page;
}
