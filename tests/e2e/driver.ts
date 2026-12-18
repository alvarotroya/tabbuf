import { chromium, type BrowserContext, type Page } from '@playwright/test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { remote } from 'webdriverio';

/**
 * What the shared specs (`*.shared.spec.ts`) do to a browser, so that the same specs run in
 * Chromium through Playwright and in Firefox through WebDriver BiDi. Playwright cannot load
 * extensions into Firefox.
 */
export interface Driver {
  /** Opens test pages with these titles in the main window, in order. */
  seedTabs(titles: string[]): Promise<void>;
  /** Opens the editor as a tab of the main window and waits for the buffer. */
  openManager(): Promise<void>;
  /** Types Vim keys. `<CR>`, `<Esc>`, `<Tab>` and `<C-l>` are pressed as keys. */
  keys(input: string): Promise<void>;
  /** Buffer lines as shown, with the URL after a tab character where shown. */
  buffer(): Promise<string[]>;
  /** The text of an element of the editor page, or '' when it is missing or hidden. */
  text(selector: string): Promise<string>;
  /** Titles of the test pages in tab order, with the group name in brackets. */
  readTabs(): Promise<string[]>;
  /** Runs `fn` in an extension page, where the extension's APIs are available. */
  run<A, T>(fn: (arg: A) => T | Promise<T>, arg: A): Promise<T>;
  /** Runs `fn` in the editor page. */
  inEditor<A, T>(fn: (arg: A) => T | Promise<T>, arg: A): Promise<T>;
  /** Saves a PNG of the editor page, for debugging and manual checks. */
  screenshot(file: string): Promise<void>;
  close(): Promise<void>;
}

export type BrowserName = 'chromium' | 'firefox';

/**
 * `test` has bookmarks as a required permission (`VITE_E2E=1`); `optional` has the shipping
 * manifest (`VITE_E2E=optional`). `pnpm build:e2e` builds both for both browsers.
 */
export type Build = 'test' | 'optional';

const root = path.resolve(import.meta.dirname, '../..');
export const outputDir = (build: Build) => path.join(root, build === 'test' ? '.output-e2e' : '.output-e2e-optional');

export function launchChromium(build: Build = 'test'): Promise<BrowserContext> {
  const extension = path.join(outputDir(build), 'chrome-mv3');
  return chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: process.env.HEADED !== '1',
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
}

const NAMED: Record<string, { playwright: string; webdriver: string[] }> = {
  '<CR>': { playwright: 'Enter', webdriver: [''] },
  '<Esc>': { playwright: 'Escape', webdriver: [''] },
  '<Tab>': { playwright: 'Tab', webdriver: [''] },
  '<C-l>': { playwright: 'Control+l', webdriver: ['', 'l'] },
};
const KEY_PARTS = /(<CR>|<Esc>|<Tab>|<C-l>)/;

function bufferLines(): string[] {
  return [...document.querySelectorAll('.cm-line')].map((el) => {
    const copy = el.cloneNode(true) as HTMLElement;
    for (const w of copy.querySelectorAll('.tb-sep')) w.replaceWith('\t');
    return copy.textContent ?? '';
  });
}

/** The buffer is rendered and has focus, so typed keys reach Vim. */
function editorReady(): boolean {
  const content = document.querySelector('.cm-content');
  return !!content && content.textContent !== '' && document.activeElement === content;
}

function visibleText(selector: string): string {
  const el = document.querySelector(selector);
  return el?.checkVisibility() ? (el.textContent ?? '') : '';
}

/** Test pages of a window as `[group] title`, read with the extension's APIs. */
async function windowLayout(arg: { site: string; windowId?: number }): Promise<string[]> {
  const tabs = await chrome.tabs.query(arg.windowId !== undefined ? { windowId: arg.windowId } : {});
  const groups = await chrome.tabGroups.query({});
  return tabs
    .filter((t) => t.url?.startsWith(arg.site))
    .sort((a, b) => a.index - b.index)
    .map((t) => {
      const g = groups.find((x) => x.id === t.groupId);
      return g ? `[${g.title}] ${t.title}` : (t.title ?? '');
    });
}

export async function chromiumDriver(site: string, build: Build): Promise<Driver> {
  const context = await launchChromium(build);
  let [sw] = context.serviceWorkers();
  sw ??= await context.waitForEvent('serviceworker');
  await sw.evaluate(() => chrome.storage.local.set({ settings: { seenHelp: true } }));
  const extensionId = sw.url().split('/')[2]!;
  let page: Page | undefined;
  const editor = () => {
    if (!page) throw new Error('openManager() first');
    return page;
  };
  return {
    async seedTabs(titles) {
      for (const t of titles) await (await context.newPage()).goto(`${site}/${encodeURIComponent(t)}`);
    },
    async openManager() {
      page = await context.newPage();
      await page.goto(`chrome-extension://${extensionId}/manager.html`);
      await page.waitForFunction(editorReady);
    },
    async keys(input) {
      for (const part of input.split(KEY_PARTS).filter(Boolean)) {
        const named = NAMED[part];
        if (named) await editor().keyboard.press(named.playwright);
        else await editor().keyboard.type(part, { delay: 10 });
        if (part === '<CR>') await editor().waitForTimeout(50);
      }
    },
    buffer: () => editor().evaluate(bufferLines),
    text: (selector) => editor().evaluate(visibleText, selector),
    readTabs: () => sw.evaluate(windowLayout, { site, windowId: undefined }),
    run: (fn, arg) => sw.evaluate(fn as never, arg) as never,
    inEditor: (fn, arg) => editor().evaluate(fn as never, arg) as never,
    screenshot: async (file) => void (await editor().screenshot({ path: file })),
    close: () => context.close(),
  };
}

const ADDON_ID = 'tabspoon@alvarotroya.github.io';
const ADDON_UUID = '7ab5900e-3c8f-4f6e-9b1a-1d2c3e4f5a6b';

function firefoxXpi(build: Build): string {
  const dir = outputDir(build);
  // The newest one: zips of earlier versions stay in the folder after a version bump.
  const zip = readdirSync(dir)
    .filter((f) => f.endsWith('-firefox.zip'))
    .sort((a, b) => statSync(path.join(dir, b)).mtimeMs - statSync(path.join(dir, a)).mtimeMs)[0];
  if (!zip) throw new Error('No Firefox test build: run pnpm build:e2e');
  return path.join(dir, zip);
}

export async function firefoxDriver(site: string, build: Build): Promise<Driver> {
  const browser = await remote({
    logLevel: 'error',
    capabilities: {
      browserName: 'firefox',
      // Lets WebDriver run scripts in extension pages.
      'wdio:geckodriverOptions': { allowSystemAccess: true } as Record<string, unknown>,
      'moz:firefoxOptions': {
        args: process.env.HEADED === '1' ? [] : ['-headless'],
        // A fixed internal UUID, so the extension's pages have a known address.
        prefs: {
          'extensions.webextensions.uuids': JSON.stringify({ [ADDON_ID]: ADDON_UUID }),
          // Grants optional permissions without the prompt, which WebDriver cannot answer.
          // permissions.request still requires user input.
          'extensions.webextOptionalPermissionPrompts': false,
        },
      },
    },
  });
  try {
    const main = await browser.getWindowHandle();
    await browser.installAddOn(readFileSync(firefoxXpi(build)).toString('base64'), true);
    // The test build opens this window on install (see entrypoints/background.ts).
    const control = await findHandle(browser, (url) => url.includes('e2e-control'));
    await browser.switchToWindow(control);
    await browser.execute(() => chrome.storage.local.set({ settings: { seenHelp: true } }));
    const mainWindowId = await browser.execute(async () => {
      const windows = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] });
      return windows.find((w) => !w.tabs?.some((t) => t.url?.includes('e2e-control')))!.id!;
    });
    let editor: string | undefined;

    const inControl = async <T>(fn: () => Promise<T>): Promise<T> => {
      await browser.switchToWindow(control);
      try {
        return await fn();
      } finally {
        await browser.switchToWindow(editor ?? main);
      }
    };
    const inEditor = async () => {
      if (!editor) throw new Error('openManager() first');
      return browser;
    };

    return {
      seedTabs: (titles) =>
        inControl(() =>
          browser.execute(
            async (urls: string[], windowId: number) => {
              const ids: number[] = [];
              for (const url of urls) ids.push((await chrome.tabs.create({ windowId, url, active: false })).id!);
              for (let i = 0; i < 100; i++) {
                const tabs = await Promise.all(ids.map((id) => chrome.tabs.get(id)));
                if (tabs.every((t) => t.status === 'complete' && t.title && !t.title.startsWith('127.0.0.1'))) return;
                await new Promise((r) => setTimeout(r, 50));
              }
            },
            titles.map((t) => `${site}/${encodeURIComponent(t)}`),
            mainWindowId,
          ),
        ),
      async openManager() {
        await inControl(() =>
          browser.execute(
            (windowId: number) => void chrome.tabs.create({ windowId, url: chrome.runtime.getURL('/manager.html') }),
            mainWindowId,
          ),
        );
        editor = await findHandle(browser, (url) => url.includes('/manager.html'));
        await browser.switchToWindow(editor);
        await browser.waitUntil(() => browser.execute(editorReady));
      },
      async keys(input) {
        const b = await inEditor();
        for (const part of input.split(KEY_PARTS).filter(Boolean)) {
          const named = NAMED[part];
          await b.keys(named ? named.webdriver : [...part]);
          if (part === '<CR>') await b.pause(50);
        }
      },
      buffer: async () => (await inEditor()).execute(bufferLines),
      text: async (selector) => (await inEditor()).execute(visibleText, selector),
      readTabs: () => inControl(() => browser.execute(windowLayout, { site, windowId: mainWindowId })),
      run: (fn, arg) => inControl(() => browser.execute(fn as never, arg)) as never,
      inEditor: async (fn, arg) => (await inEditor()).execute(fn as never, arg) as never,
      screenshot: async (file) => void (await (await inEditor()).saveScreenshot(file)),
      close: () => browser.deleteSession(),
    };
  } catch (e) {
    await browser.deleteSession();
    throw e;
  }
}

async function findHandle(browser: WebdriverIO.Browser, match: (url: string) => boolean): Promise<string> {
  let found: string | undefined;
  await browser.waitUntil(
    async () => {
      for (const handle of await browser.getWindowHandles()) {
        await browser.switchToWindow(handle);
        if (match(await browser.getUrl())) {
          found = handle;
          return true;
        }
      }
      return false;
    },
    { timeout: 10_000, interval: 200 },
  );
  return found!;
}
