import { test as base, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { chromiumDriver, firefoxDriver, launchChromium, type BrowserName, type Build, type Driver } from './driver';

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
  context: async ({}, use) => {
    const context = await launchChromium();
    await use(context);
    await context.close();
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
      await page.locator('.cm-content').waitFor();
      await page.waitForFunction(() => document.querySelector('.cm-content')?.textContent !== '');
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

/** Titles of the test pages, in tab order, with the group name in brackets. */
export async function layout(sw: Worker): Promise<string[]> {
  return (await tabs(sw))
    .filter((t) => !t.url.startsWith('chrome-extension://') && t.url !== 'about:blank')
    .map((t) => (t.group ? `[${t.group.title}] ${t.title}` : t.title));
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

/** Types Vim keys into the editor. `<CR>` and `<Esc>` are pressed as keys. */
export async function keys(page: Page, input: string) {
  const named: Record<string, string> = { '<Tab>': 'Tab', '<S-Tab>': 'Shift+Tab', '<C-n>': 'Control+n', '<C-p>': 'Control+p' };
  for (const part of input.split(/(<CR>|<Esc>|<C-l>|<Tab>|<S-Tab>|<C-n>|<C-p>)/).filter(Boolean)) {
    if (named[part]) {
      await page.keyboard.press(named[part]);
      continue;
    }
    if (part === '<CR>') {
      await page.keyboard.press('Enter');
      // Let the Vim command line close before the next keys.
      await page.waitForTimeout(50);
    }
    else if (part === '<Esc>') await page.keyboard.press('Escape');
    else if (part === '<C-l>') await page.keyboard.press('Control+l');
    else await page.keyboard.type(part, { delay: 10 });
  }
}

/** Buffer lines as shown, with the URL after a tab character where shown. */
export async function bufferText(page: Page): Promise<string[]> {
  return page.locator('.cm-line').evaluateAll((els) =>
    els.map((el) => {
      const copy = el.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('.tb-sep').forEach((w) => w.replaceWith('\t'));
      return copy.textContent ?? '';
    }),
  );
}

/** Opens the popup through the background script, as the shortcut does. */
export async function openPopup(context: BrowserContext, sw: Worker, fromTitle?: string): Promise<Page> {
  await setSettings(sw, { openIn: 'popup' });
  const opened = context.waitForEvent('page', (p) => p.url().includes('manager.html?window='));
  await triggerShortcut(sw, fromTitle);
  const page = await opened;
  await page.locator('.cm-content').waitFor();
  await page.waitForFunction(() => document.querySelector('.cm-content')?.textContent !== '');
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
  await page.locator('.cm-content').waitFor();
  await page.waitForFunction(() => document.querySelector('.cm-content')?.textContent !== '');
  return page;
}
