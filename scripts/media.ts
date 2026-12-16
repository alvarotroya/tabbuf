/**
 * Store screenshots, the README demo GIF and the social preview image.
 *
 *     pnpm media
 *
 * Loads the end-to-end build (it has the bookmarks permission and the `openManager` hook) into
 * Chromium with seeded tabs, groups and bookmarks. Every https request is answered locally
 * with a page that has the right title, so nothing goes over the network. Needs ffmpeg for
 * the GIF. Not run in CI. SKIP_SCREENSHOTS=1 reuses the screenshots and redoes the GIF and preview.
 */
import { chromium, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const extensionPath = path.join(root, '.output-e2e/chrome-mv3');
const screenshots = path.join(root, 'store/screenshots');
const media = path.join(root, 'docs/media');
const SIZE = { width: 1280, height: 800 };
/** The demo is shorter than a screenshot: the buffer fills only the top half of 800 px. */
const DEMO_SIZE = { width: 1200, height: 560 };

interface SeedTab {
  title: string;
  url: string;
  group?: string;
}

const GROUPS: Record<string, string> = { Research: 'blue', Reading: 'green' };

const TABS: SeedTab[] = [
  { title: 'Inbox (3) - Mail', url: 'https://mail.example.com/inbox' },
  { title: 'Q3 planning - Docs', url: 'https://docs.example.com/d/q3-planning' },
  { title: 'Design review - Docs', url: 'https://docs.example.com/d/design-review' },
  { title: 'oil.nvim', url: 'https://github.com/stevearc/oil.nvim', group: 'Research' },
  { title: 'Vim help: motion.txt', url: 'https://vimhelp.org/motion.txt.html', group: 'Research' },
  { title: 'CodeMirror Reference Manual', url: 'https://codemirror.net/docs/ref/', group: 'Research' },
  { title: 'chrome.tabGroups API', url: 'https://developer.chrome.com/docs/extensions/reference/api/tabGroups', group: 'Research' },
  { title: 'Practical Vim, chapter 5', url: 'https://reading.example.com/practical-vim/5', group: 'Reading' },
  { title: 'The Unix philosophy', url: 'https://reading.example.com/unix-philosophy', group: 'Reading' },
  { title: 'Release notes', url: 'https://example.com/releases?utm_source=newsletter&utm_medium=email' },
  { title: 'Weather - Berlin', url: 'https://weather.example.com/berlin' },
  { title: 'Inbox (3) - Mail', url: 'https://mail.example.com/inbox' },
];

const BOOKMARKS = {
  Work: [
    ['Issue tracker', 'https://issues.example.com/'],
    ['CI dashboard', 'https://ci.example.com/'],
    ['Design docs', 'https://docs.example.com/design'],
  ],
  Reading: [
    ['Practical Vim', 'https://reading.example.com/practical-vim'],
    ['The Unix philosophy', 'https://reading.example.com/unix-philosophy'],
  ],
  Tools: [
    ['oil.nvim', 'https://github.com/stevearc/oil.nvim'],
    ['Vim help', 'https://vimhelp.org/'],
  ],
} as const;

const COLORS = ['#e06c75', '#61afef', '#98c379', '#e5c07b', '#c678dd', '#56b6c2'];

/** A page with the title the seed asks for and a letter icon, served for any https URL. */
function fakePage(url: string): string {
  const title = TABS.find((t) => t.url === url)?.title ?? new URL(url).hostname;
  const host = new URL(url).hostname.replace(/^www\./, '');
  const color = COLORS[[...host].reduce((n, c) => n + c.charCodeAt(0), 0) % COLORS.length];
  const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="3" fill="${color}"/><text x="8" y="12" font-size="11" font-family="sans-serif" text-anchor="middle" fill="#fff">${host[0]!.toUpperCase()}</text></svg>`;
  const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!doctype html><title>${escapeHtml(title)}</title><link rel="icon" href="data:image/svg+xml,${encodeURIComponent(icon)}"><h1>${escapeHtml(title)}</h1>`;
}

async function launch(videoDir?: string): Promise<{ context: BrowserContext; sw: Worker }> {
  const size = videoDir ? DEMO_SIZE : SIZE;
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: process.env.HEADED !== '1',
    viewport: size,
    deviceScaleFactor: 1,
    colorScheme: 'dark',
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    ...(videoDir ? { recordVideo: { dir: videoDir, size } } : {}),
  });
  await context.route(/^https:\/\//, (route) => route.fulfill({ contentType: 'text/html', body: fakePage(route.request().url()) }));
  let [sw] = context.serviceWorkers();
  sw ??= await context.waitForEvent('serviceworker');
  await sw.evaluate(() => chrome.storage.local.set({ settings: { seenHelp: true, theme: 'tokyonight' } }));
  return { context, sw };
}

async function seed(context: BrowserContext, sw: Worker) {
  const first = context.pages()[0] ?? (await context.newPage());
  await first.goto(TABS[0]!.url);
  for (const tab of TABS.slice(1)) await (await context.newPage()).goto(tab.url);
  await sw.evaluate(
    async ({ tabs, groups }) => {
      const all = await chrome.tabs.query({ currentWindow: true });
      for (const [title, color] of Object.entries(groups)) {
        const urls = tabs.filter((t) => t.group === title).map((t) => t.url);
        const ids = all.filter((t) => urls.includes(t.url ?? '')).map((t) => t.id!);
        const id = await chrome.tabs.group({ tabIds: ids as [number, ...number[]] });
        await chrome.tabGroups.update(id, { title, color: color as chrome.tabGroups.Color });
      }
      const weather = all.find((t) => t.url?.includes('weather'));
      if (weather) await chrome.tabs.update(weather.id!, { active: true });
    },
    { tabs: TABS, groups: GROUPS },
  );
  await sw.evaluate(async (folders) => {
    for (const [name, items] of Object.entries(folders)) {
      const folder = await chrome.bookmarks.create({ parentId: '1', title: name });
      for (const [title, url] of items) await chrome.bookmarks.create({ parentId: folder.id, title, url });
    }
    await chrome.bookmarks.create({ parentId: '2', title: 'Recipes', url: 'https://recipes.example.com/' });
  }, BOOKMARKS);
}

/** Opens the editor as the shortcut does, from the active tab. */
async function openEditor(context: BrowserContext, sw: Worker): Promise<Page> {
  const opened = context.waitForEvent('page', (p) => p.url().includes('manager.html'));
  await sw.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    await (globalThis as { openManager?: (id?: number) => Promise<void> }).openManager?.(tab?.windowId);
  });
  const page = await opened;
  await page.locator('.cm-content').waitFor();
  await page.waitForFunction(() => document.querySelector('.cm-content')?.textContent !== '');
  await page.waitForTimeout(300);
  return page;
}

async function setTheme(sw: Worker, page: Page, theme: string) {
  await sw.evaluate(async (theme) => {
    const current = (await chrome.storage.local.get('settings')).settings ?? {};
    await chrome.storage.local.set({ settings: { ...current, theme } });
  }, theme);
  await page.waitForFunction((t) => document.documentElement.dataset.theme === t, theme);
  await page.waitForTimeout(200);
}

/** Keys shown in the corner while they are typed, so the GIF shows what was pressed. */
async function showKeys(page: Page) {
  await page.evaluate(() => {
    const box = document.createElement('div');
    box.id = 'media-keys';
    box.style.cssText =
      'position:fixed;right:24px;bottom:56px;z-index:9;padding:6px 12px;border-radius:6px;font:600 20px ui-monospace,monospace;' +
      'background:rgba(0,0,0,.72);color:#fff;opacity:0;transition:opacity .15s';
    document.body.append(box);
  });
}

async function type(page: Page, keys: string, label = keys, pause = 110) {
  await page.evaluate((label) => {
    const box = document.getElementById('media-keys')!;
    box.textContent = label;
    box.style.opacity = '1';
  }, label);
  for (const part of keys.split(/(<CR>|<Esc>)/).filter(Boolean)) {
    if (part === '<CR>') await page.keyboard.press('Enter');
    else if (part === '<Esc>') await page.keyboard.press('Escape');
    else await page.keyboard.type(part, { delay: pause });
    await page.waitForTimeout(pause);
  }
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    document.getElementById('media-keys')!.style.opacity = '0';
  });
}

/** Moves the cursor to the first line that contains `text`. */
async function goTo(page: Page, text: string) {
  const index = await page.locator('.cm-line').evaluateAll((els, t) => els.findIndex((el) => el.textContent?.includes(t)), text);
  if (index < 0) throw new Error(`No line with "${text}"`);
  await page.keyboard.type('gg', { delay: 20 });
  if (index > 0) await page.keyboard.type(`${index}j`, { delay: 20 });
}

async function takeScreenshots() {
  const { context, sw } = await launch();
  await seed(context, sw);
  const page = await openEditor(context, sw);
  mkdirSync(screenshots, { recursive: true });

  await page.screenshot({ path: path.join(screenshots, '1-tab-buffer.png') });

  for (const command of [':dedup', ':groupby domain']) {
    await page.keyboard.type(command);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(100);
  }
  await goTo(page, 'Reading');
  await page.keyboard.type('wciwBooks', { delay: 10 });
  await page.keyboard.press('Escape');
  await page.keyboard.type(':w');
  await page.keyboard.press('Enter');
  await page.locator('#confirm:not([hidden])').waitFor();
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(screenshots, '2-grouping.png') });
  await page.keyboard.press('n');
  await page.keyboard.type(':e!');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);

  await page.keyboard.type(':e bookmarks');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('.tb-name')?.textContent?.startsWith('bookmarks'));
  await page.keyboard.type('zR', { delay: 20 });
  await goTo(page, 'Tools');
  await page.keyboard.type('zc', { delay: 20 });
  await goTo(page, 'CI dashboard');
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(screenshots, '3-bookmark-buffer.png') });

  await page.keyboard.press('Control+6');
  await page.waitForTimeout(200);
  await setTheme(sw, page, 'gruvbox-light');
  await page.keyboard.type('gd', { delay: 20 });
  await page.waitForTimeout(200);
  await goTo(page, 'oil.nvim');
  await page.screenshot({ path: path.join(screenshots, '4-theme-titles-only.png') });
  await page.keyboard.type('gd', { delay: 20 });

  await setTheme(sw, page, 'tokyonight');
  await page.keyboard.type('g?', { delay: 20 });
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(screenshots, '5-help.png') });
  await context.close();
}

async function recordDemo() {
  const dir = mkdtempSync(path.join(tmpdir(), 'tabspoon-media-'));
  const { context, sw } = await launch(dir);
  await seed(context, sw);
  const page = await openEditor(context, sw);
  await showKeys(page);
  await page.waitForTimeout(800);

  // Move "Release notes" into the Research group: dd, then p under the header.
  await goTo(page, 'Release notes');
  await page.waitForTimeout(400);
  await type(page, 'dd');
  await goTo(page, 'Research');
  await page.waitForTimeout(300);
  await type(page, 'p');
  await type(page, '>>');
  // Rename the group.
  await goTo(page, 'Research');
  await page.waitForTimeout(300);
  await type(page, 'wciwDocs<Esc>', 'ciw Docs');
  await type(page, ':w<CR>', ':w');
  await page.locator('#confirm:not([hidden])').waitFor();
  await page.waitForTimeout(1800);
  await type(page, 'y');
  await page.waitForTimeout(2200);

  const video = page.video();
  await context.close();
  const webm = await video!.path();
  mkdirSync(media, { recursive: true });
  const gif = path.join(media, 'demo.gif');
  const palette = path.join(dir, 'palette.png');
  const filters = 'fps=10,scale=900:-1:flags=lanczos';
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-vf', `${filters},palettegen=max_colors=64:stats_mode=diff`, palette]);
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-i', webm, '-i', palette,
    '-lavfi', `${filters}[x];[x][1:v]paletteuse=dither=none:diff_mode=rectangle`,
    gif,
  ]);
  console.log(`demo.gif: ${(statSync(gif).size / 1e6).toFixed(2)} MB`);
  rmSync(dir, { recursive: true, force: true });
}

/** 1280×640 image for the repository's social preview: name, one line, and the tab buffer. */
async function socialPreview() {
  const browser = await chromium.launch({ channel: 'chromium' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 640 }, deviceScaleFactor: 1 });
  const image = readFileSync(path.join(screenshots, '1-tab-buffer.png')).toString('base64');
  await page.setContent(`<!doctype html>
    <style>
      body { margin: 0; width: 1280px; height: 640px; background: #1a1b26; color: #c0caf5;
             font-family: ui-sans-serif, system-ui, sans-serif; display: flex; align-items: center; overflow: hidden }
      .text { width: 470px; padding: 0 0 0 72px; flex: none }
      h1 { font-size: 76px; margin: 0 0 20px; color: #fff; letter-spacing: -1px }
      p { font-size: 30px; line-height: 1.35; margin: 0; color: #a9b1d6 }
      code { font-family: ui-monospace, monospace; color: #7aa2f7 }
      .shot { width: 700px; height: 360px; margin-left: 24px; overflow: hidden; border-radius: 10px; border: 1px solid #3b4261;
              box-shadow: 0 10px 40px rgba(0,0,0,.5); background: #1a1b26 }
      .shot img { width: 1100px; margin: 4px 0 0 -110px; display: block }
    </style>
    <div class="text"><h1>Tabspoon</h1><p>Edit your browser tabs as a text buffer with Vim keys. <code>:w</code> applies.</p></div>
    <div class="shot"><img src="data:image/png;base64,${image}"></div>`);
  await page.waitForLoadState('load');
  mkdirSync(media, { recursive: true });
  await page.screenshot({ path: path.join(media, 'social-preview.png') });
  await browser.close();
}

if (!process.env.SKIP_SCREENSHOTS) await takeScreenshots();
await recordDemo();
await socialPreview();
console.log(`Wrote ${readdirSync(screenshots).join(', ')} and docs/media/{demo.gif,social-preview.png}`);
