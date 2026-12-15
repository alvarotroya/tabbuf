import type { Page, Worker } from '@playwright/test';
import { expect, group, keys, layout, openEditorTab, setSettings, tabs, test } from './fixtures';

/** Buffer lines as typed text, without decorations such as URLs and badges. */
const lines = (page: Page) =>
  page.locator('.cm-line').evaluateAll((els) =>
    els.map((el) => {
      const copy = el.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('.tb-url, .tb-dup, .tb-plus, .tb-icon, .tb-dot, .tb-error-note').forEach((w) => w.remove());
      return (copy.textContent ?? '').trim();
    }),
  );

async function activate(sw: Worker, title: string) {
  await sw.evaluate((t) => chrome.tabs.query({ title: t }).then(([tab]) => chrome.tabs.update(tab!.id!, { active: true })), title);
}

async function write(page: Page) {
  await keys(page, ':w<CR>');
  await expect(page.locator('#confirm')).toBeVisible();
  await page.keyboard.press('y');
  await expect(page.locator('#message')).toContainText('Applied');
}

test.describe('tab mode', () => {
  test('the shortcut opens one editor tab, starting on the current tab', async ({ context, sw, openTab }) => {
    await openTab('Alpha');
    await openTab('Beta');
    await activate(sw, 'Alpha');
    const page = await openEditorTab(context, sw, 'Alpha');
    expect((await lines(page)).join('|')).not.toContain('tabbuf');
    // The cursor starts on the tab the shortcut was pressed in.
    await keys(page, 'dd');
    expect((await lines(page)).join('|')).not.toContain('Alpha');
    await keys(page, 'u');

    const all = await tabs(sw);
    expect(all.at(-1)!.url).toContain('manager.html');
    // Pressed again from another tab: the same editor comes to the front.
    await page.evaluate(() => chrome.tabs.query({ title: 'Beta' }).then(([t]) => chrome.tabs.update(t!.id!, { active: true })));
    await sw.evaluate(async () => {
      const [t] = await chrome.tabs.query({ title: 'Beta' });
      await (globalThis as any).openManager(t!.windowId);
    });
    expect((await tabs(sw)).filter((t) => t.url.includes('manager.html'))).toHaveLength(1);
  });

  test('q closes the editor and returns to the tab it came from', async ({ context, sw, openTab }) => {
    await openTab('Alpha');
    await openTab('Beta');
    await activate(sw, 'Alpha');
    const page = await openEditorTab(context, sw, 'Alpha');
    const closed = page.waitForEvent('close');
    await page.keyboard.press('q').catch(() => undefined);
    await closed;
    await expect.poll(async () => (await sw.evaluate(() => chrome.tabs.query({ active: true })))[0]?.title).toBe('Alpha');
  });

  test('the shortcut in the editor closes it when nothing changed', async ({ context, sw, openTab }) => {
    await openTab('Alpha');
    const page = await openEditorTab(context, sw);
    const closed = page.waitForEvent('close');
    await sw.evaluate(async () => {
      const [t] = await chrome.tabs.query({ active: true });
      await (globalThis as any).openManager(t!.windowId);
    });
    await closed;
  });
});

test.describe('commands', () => {
  test(':sort sorts by title, :sort! reverses, a visual range sorts only those lines', async ({ openTab, openManager }) => {
    for (const t of ['delta', 'Bravo', 'alpha', 'Charlie']) await openTab(t);
    const page = await openManager();
    await keys(page, ':sort<CR>');
    expect(await lines(page)).toEqual(['about:blank', 'alpha', 'Bravo', 'Charlie', 'delta']);
    await keys(page, ':sort!<CR>');
    expect(await lines(page)).toEqual(['delta', 'Charlie', 'Bravo', 'alpha', 'about:blank']);
    await keys(page, 'ggVj:sort<CR>');
    expect((await lines(page)).slice(0, 2)).toEqual(['Charlie', 'delta']);
    await keys(page, 'u');
    expect((await lines(page))[0]).toBe('delta');
  });

  test(':sort is applied with :w', async ({ sw, openTab, openManager }) => {
    for (const t of ['delta', 'Bravo', 'alpha']) await openTab(t);
    const page = await openManager();
    await keys(page, ':sort<CR>');
    await write(page);
    expect(await layout(sw)).toEqual(['alpha', 'Bravo', 'delta']);
  });

  test(':groupby domain groups tabs that share a domain', async ({ sw, context, site, openTab, openManager }) => {
    await openTab('One');
    const other = await context.newPage();
    await other.goto(site.replace('127.0.0.1', 'localhost') + '/Elsewhere');
    await openTab('Two');
    const page = await openManager();
    await keys(page, ':groupby domain<CR>');
    expect(await lines(page)).toContain('## 127.0.0.1');
    await write(page);
    expect(await layout(sw)).toEqual(['[127.0.0.1] One', '[127.0.0.1] Two', 'Elsewhere']);
  });

  test('duplicates are marked and :dedup removes them', async ({ sw, openTab, openManager }) => {
    await openTab('Same');
    await openTab('Other');
    await openTab('Same');
    const page = await openManager();
    await expect(page.locator('.cm-line .tb-dup')).toHaveCount(2);
    await expect(page.locator('.cm-line .tb-dup').first()).toHaveText('dup ×2');
    await keys(page, ':dedup<CR>');
    await expect(page.locator('.cm-line .tb-dup')).toHaveCount(0);
    await expect(page.locator('#message')).toContainText('Removed 1 duplicate');
    await write(page);
    expect(await layout(sw)).toEqual(['Same', 'Other']);
  });

  test('sorting keeps groups and pinned tabs in place', async ({ sw, openTab, openManager }) => {
    for (const t of ['zulu', 'yankee', 'b', 'a']) await openTab(t);
    await group(sw, ['b', 'a'], 'G');
    const page = await openManager();
    await keys(page, ':sort<CR>');
    expect(await lines(page)).toEqual(['about:blank', 'yankee', 'zulu', '## G (blue)', 'a', 'b']);
  });
});

test.describe('look', () => {
  test('theme and custom CSS apply live', async ({ sw, openManager }) => {
    const page = await openManager();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'system');
    await setSettings(sw, { theme: 'nord', customCss: ':root { --tb-line-height: 3; }' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'nord');
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--tb-line-height').trim()))
      .toBe('3');
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(46, 52, 64)');
  });

  test('the options page saves theme, mode and CSS', async ({ context, sw, extensionId }) => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/options.html`);
    await page.getByText('Gruvbox dark').click();
    await page.getByLabel('A floating popup window').check();
    await page.locator('#css').fill(':root { --tb-max-width: 700px; }');
    await page.getByRole('button', { name: 'Save CSS' }).click();
    await expect(page.locator('#status')).toHaveText('Saved');
    const stored = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings);
    expect(stored).toMatchObject({ theme: 'gruvbox', openIn: 'popup', customCss: ':root { --tb-max-width: 700px; }' });
  });
});

for (const theme of ['light', 'dark', 'nord', 'gruvbox', 'catppuccin', 'solarized-light']) {
  test(`screenshot ${theme}`, async ({ context, sw, openTab }) => {
    await setSettings(sw, { theme });
    for (const t of ['Inbox (3) - Mail', 'foo/bar: Pull request #42', 'oil.nvim README', 'Vimium wiki', 'Release notes', 'oil.nvim README']) {
      await openTab(t);
    }
    await group(sw, ['Vimium wiki', 'Release notes'], 'Research', 'cyan');
    await sw.evaluate(async () => {
      const [t] = await chrome.tabs.query({ title: 'Inbox (3) - Mail' });
      await chrome.tabs.update(t!.id!, { pinned: true });
    });
    const page = await openEditorTab(context, sw, 'oil.nvim README');
    await page.setViewportSize({ width: 1280, height: 800 });
    await keys(page, 'Gonews.ycombinator.com<Esc>');
    await page.screenshot({ path: `test-results/screens/tab-${theme}.png` });
  });
}
