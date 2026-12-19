import type { Page, Worker } from '@playwright/test';
import type { Settings } from '../../src/settings';
import { expect, group, keys, layout, openEditorTab, setSettings, tabs, test } from './fixtures';

/** Buffer lines as typed text, without decorations such as URLs and badges. */
const lines = (page: Page) =>
  page.locator('.cm-line').evaluateAll((els) =>
    els.map((el) => {
      const copy = el.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('.tb-url, .tb-url-text, .tb-sep, .tb-dup, .tb-plus, .tb-icon, .tb-dot, .tb-error-note, .tb-warn-note, .tb-sign, .tb-ghost-title').forEach((w) => w.remove());
      return (copy.textContent ?? '').trim();
    }),
  );

async function storedSettings(sw: Worker): Promise<Settings> {
  return sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings as Settings);
}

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
    expect((await lines(page)).join('|')).not.toContain('Tabspoon');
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
      await globalThis.openManager(t!.windowId);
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
      await globalThis.openManager(t!.windowId);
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
    // A plain :root rule in custom CSS beats the theme.
    await setSettings(sw, { customCss: ':root { --tb-bg: rgb(1, 2, 3); }' });
    await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(1, 2, 3)');
  });

  test(':colorscheme switches and lists themes', async ({ sw, openManager }) => {
    const page = await openManager();
    await keys(page, ':colo tokyonight<CR>');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'tokyonight');
    expect((await storedSettings(sw)).theme).toBe('tokyonight');
    await keys(page, ':colo nope<CR>');
    await expect(page.locator('#message')).toContainText('E185');
    await keys(page, ':colo<CR>');
    await expect(page.locator('#message')).toContainText('tokyonight. Available: system, light, dark');
  });

  test('the options page saves theme, mode and CSS', async ({ context, sw, extensionId }) => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/options.html`);
    await page.getByText('Gruvbox dark').click();
    await page.getByLabel('A floating popup window').check();
    await page.getByLabel('Compact').check();
    await page.getByLabel(/Only when tabs close/).check();
    await page.locator('input[name=viewTab][value=urls]').check();
    await page.locator('#css').fill(':root { --tb-max-width: 700px; }');
    await expect
      .poll(async () => (await storedSettings(sw)).customCss)
      .toBe(':root { --tb-max-width: 700px; }');
    const stored = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings);
    expect(stored).toMatchObject({
      theme: 'gruvbox',
      openIn: 'popup',
      density: 'compact',
      confirm: 'simple',
      showUrls: { tab: true, popup: false },
      showTitles: { tab: false, popup: true },
    });
  });

  // #59: "Saved" showed only in the Custom CSS row, and the controls missed changes made in the editor.
  test('the options page follows changes made in the editor and reports saves in view', async ({ context, sw, extensionId }) => {
    const page = await context.newPage();
    await page.goto(`chrome-extension://${extensionId}/options.html`);
    await expect(page.locator('input[name=viewTab][value=both]')).toBeChecked();
    // As gD (URLs only) and :colorscheme in an open editor save them.
    await setSettings(sw, { showTitles: { tab: false, popup: true }, theme: 'nord' });
    await expect(page.locator('input[name=viewTab][value=urls]')).toBeChecked();
    await expect(page.locator('input[name=theme][value=nord]')).toBeChecked();
    await page.getByLabel('Compact').check();
    const status = page.locator('#status');
    await expect(status).toHaveText('Saved');
    await expect(status).toBeInViewport();
  });
});


test.describe('URLs', () => {
  const buffer = (page: Page) =>
    page.locator('.cm-line').evaluateAll((els) =>
      els.map((el) => {
        const copy = el.cloneNode(true) as HTMLElement;
        copy.querySelectorAll('.tb-sep').forEach((w) => w.replaceWith('|'));
        copy.querySelectorAll('.tb-dup, .tb-icon, .tb-dot, .tb-warn-note, .tb-sign, .tb-plus, .tb-url, .tb-ghost-title').forEach((w) => w.remove());
        return (copy.textContent ?? '').trim();
      }),
    );

  test('editing a URL loads it in the same tab', async ({ sw, site, openTab, openManager }) => {
    await openTab('Alpha');
    await openTab('Beta');
    const page = await openManager();
    expect(await buffer(page)).toContain(`Alpha|${site}/Alpha`);
    await keys(page, 'gg/Alpha<CR>$ciW' + site + '/Gamma<Esc>');
    await expect(page.locator('.tb-sign')).toHaveCount(1);
    await expect(page.locator('.tb-status')).toContainText('~1');
    await keys(page, ':w<CR>');
    await expect(page.locator('#confirm-body')).toContainText('Load a new URL (1)');
    await expect(page.locator('#confirm-body')).toContainText(`${site}/Alpha → ${site}/Gamma`);
    await page.keyboard.press('y');
    await expect(page.locator('#message')).toContainText('Applied: loaded 1');
    await expect.poll(() => layout(sw)).toEqual(['Gamma', 'Beta']);
  });

  test('gd hides and shows URLs as one undoable edit, keeping edited ones', async ({ sw, site, openTab, openManager }) => {
    await openTab('Alpha');
    await openTab('Beta');
    const page = await openManager();
    await keys(page, 'gg/Beta<CR>$ciW' + site + '/Delta<Esc>gd');
    const hidden = await buffer(page);
    expect(hidden).toContain('Alpha');
    expect(hidden).toContain(`Beta|${site}/Delta`);
    await expect(page.locator('#message')).toContainText('Titles only');
    expect((await storedSettings(sw)).showUrls.tab).toBe(false);
    await keys(page, 'gd');
    expect(await buffer(page)).toContain(`Alpha|${site}/Alpha`);
    await keys(page, 'u');
    expect(await buffer(page)).toContain('Alpha');
    await keys(page, ':set urls<CR>');
    expect(await buffer(page)).toContain(`Alpha|${site}/Alpha`);
    await keys(page, 'u');
    expect(await buffer(page)).toContain('Alpha');
    expect(await buffer(page)).toContain(`Beta|${site}/Delta`);
  });

  test('gD shows only URLs: a substitution changes only URLs and :w loads them', async ({ sw, site, openTab, openManager }) => {
    await openTab('Alpha');
    await openTab('Beta');
    const page = await openManager();
    await keys(page, 'gD');
    expect(await buffer(page)).toEqual(expect.arrayContaining([`${site}/Alpha`, `${site}/Beta`]));
    await expect(page.locator('.tb-ghost-title').first()).toBeVisible();
    await expect(page.locator('.tb-view')).toHaveText('urls');
    expect((await storedSettings(sw)).showTitles.tab).toBe(false);
    await keys(page, ':%s/Alpha/Gamma/<CR>');
    expect(await buffer(page)).toContain(`${site}/Gamma`);
    await write(page);
    await expect.poll(() => layout(sw)).toEqual(['Gamma', 'Beta']);
    await expect(page.locator('.tb-view')).toHaveText('urls');
    await keys(page, 'gD');
    expect(await buffer(page)).toContain(`Beta|${site}/Beta`);
  });

  test('the cursor moves inside a URL like in any text', async ({ site, openTab, openManager }) => {
    await openTab('Alpha');
    const page = await openManager();
    await keys(page, 'gg/Alpha<CR>$x');
    expect(await buffer(page)).toContain(`Alpha|${site}/Alph`);
    await keys(page, 'u0f/;;lD');
    expect(await buffer(page)).toContain(`Alpha|${site}/`);
  });

  test('ciW at the end of a line replaces the URL, not the start of the next line', async ({ sw, site, openTab, openManager }) => {
    await openTab('Alpha');
    await openTab('Beta');
    await openTab('Gamma');
    await group(sw, ['Alpha', 'Beta'], 'G');
    const page = await openManager();
    // URLs ending in a symbol, as many real ones do.
    await keys(page, ':%s#Alpha$#Alpha/#<CR>:%s#Beta$#Beta_(x)#<CR>');
    for (const title of ['Alpha', 'Beta']) {
      await keys(page, `gg/${title}<CR>$ciWexample.org<Esc>`);
      const lines = await buffer(page);
      expect(lines).toContain(`${title}|example.org`);
      expect(lines).toContain(`Gamma|${site}/Gamma`);
      await keys(page, 'u');
      // One u undoes the whole change, as in Vim.
      expect(await buffer(page)).toContain(`${title}|${site}/${title === 'Alpha' ? 'Alpha/' : 'Beta_(x)'}`);
    }
    // aW on the last WORD takes the whitespace before it, here the separator, and stops at the line end.
    await keys(page, 'gg/Beta<CR>$daW');
    const after = await buffer(page);
    expect(after).toContain('Beta');
    expect(after).toContain(`Gamma|${site}/Gamma`);
  });

  test(':cleanurls removes tracking parameters', async ({ context, sw, site, openManager }) => {
    const tab = await context.newPage();
    await tab.goto(`${site}/Alpha?utm_source=x&id=1`);
    const page = await openManager();
    await keys(page, ':cleanurls<CR>');
    await expect(page.locator('#message')).toContainText('Removed tracking parameters from 1 URL');
    await keys(page, ':w<CR>y');
    await expect.poll(() => tabs(sw).then((t) => t.map((x) => x.url))).toContain(`${site}/Alpha?id=1`);
  });

  test('Tab in insert mode types a tab character, so a new line can have a title', async ({ openTab, openManager }) => {
    await openTab('Alpha');
    const page = await openManager();
    await keys(page, 'GoSomething');
    await page.keyboard.press('Tab');
    await keys(page, 'example.org<Esc>');
    expect(await buffer(page)).toContain('Something|example.org');
    await expect(page.locator('.cm-content')).toBeFocused();
  });
});

test.describe('command line', () => {
  const input = (page: Page) => page.locator('.cm-vim-panel input');

  test('Tab, Ctrl-N and Ctrl-P complete commands and arguments', async ({ openManager }) => {
    const page = await openManager();
    await keys(page, ':ded<Tab>');
    await expect(input(page)).toHaveValue('dedup');
    await keys(page, '<Esc><Esc>:set no<Tab>');
    await expect(input(page)).toHaveValue('set nourls');
    await expect(page.locator('.tb-complete [role=option]')).toHaveCount(4);
    await keys(page, '<C-n>');
    await expect(input(page)).toHaveValue('set notitles');
    await keys(page, '<C-p><S-Tab>');
    await expect(input(page)).toHaveValue('set no');
    await keys(page, '<C-p>');
    await expect(input(page)).toHaveValue('set norelativenumber');
    await keys(page, '<Esc>');
    await expect(input(page)).toHaveValue('set no');
    await expect(page.locator('.tb-complete')).toBeHidden();
    await keys(page, '<Esc>:colo nor<Tab><CR>');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'nord');
  });

  test(':m0 moves a line to the top and :t. duplicates it', async ({ sw, openTab, openManager }) => {
    await openTab('Alpha');
    await openTab('Beta');
    const page = await openManager();
    await keys(page, 'gg/Beta<CR>:m0<CR>');
    expect((await lines(page))[0]).toBe('Beta');
    await keys(page, ':t.<CR>');
    expect((await lines(page)).slice(0, 2)).toEqual(['Beta', 'Beta']);
    await write(page);
    await expect.poll(() => layout(sw)).toEqual(['Beta', 'Beta', 'Alpha']);
  });
});

test.describe('protection', () => {
  test('edits that change a hidden id are refused', async ({ openTab, openManager }) => {
    await openTab('Alpha');
    await openTab('Beta');
    const page = await openManager();
    const before = await page.locator('.cm-content').textContent();
    await keys(page, ':%s/^/X/<CR>');
    await expect(page.locator('#message')).toContainText('Refused');
    await keys(page, ':%s/\\d/9/<CR>');
    expect(await page.locator('.cm-content').textContent()).toBe(before);
    await expect(page.locator('.tb-name')).toHaveText('tabspoon');
  });

  test('b moves to the previous line from the start of a title', async ({ openTab, openManager }) => {
    await openTab('Alpha one');
    await openTab('Beta');
    const page = await openManager();
    await keys(page, 'gg/Beta<CR>0');
    await expect(page.locator('.tb-status-right')).toContainText('3/3');
    await keys(page, 'b');
    await expect(page.locator('.tb-status-right')).toContainText('2/3');
  });

  test('an invalid substitute pattern leaves the buffer alone', async ({ openTab, openManager, consoleErrors }) => {
    await openTab('Alpha');
    const page = await openManager();
    const lines = await page.locator('.cm-line').count();
    await keys(page, ':%s/?utm_[^\\t]*//<CR>');
    expect(await page.locator('.cm-line').count()).toBe(lines);
    await expect(page.locator('.tb-name')).toHaveText('tabspoon');
    await expect(page.locator('#message')).toContainText('Invalid regular expression');
    // Vim logs the bad pattern too.
    expect(consoleErrors.splice(0)).toEqual([expect.stringContaining('Invalid regular expression')]);
  });

  test('a held Enter does not confirm the dialog', async ({ sw, openTab, openManager }) => {
    await openTab('Alpha');
    await openTab('Beta');
    const page = await openManager();
    await keys(page, 'gg/Beta<CR>dd:w');
    await page.keyboard.down('Enter');
    await expect(page.locator('#confirm')).toBeVisible();
    await page.locator('#confirm').evaluate(() =>
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true, bubbles: true })),
    );
    await page.keyboard.up('Enter');
    await expect(page.locator('#confirm')).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('#confirm')).toBeHidden();
    expect(await layout(sw)).toEqual(['Alpha', 'Beta']);
  });

  test('keyboard focus stays in confirmation and activates the chosen button', async ({ sw, openTab, openManager }) => {
    await openTab('Alpha');
    await openTab('Beta');
    const page = await openManager();
    await keys(page, 'gg/Beta<CR>dd:w<CR>');
    const cancel = page.getByRole('button', { name: 'Cancel' });
    const apply = page.getByRole('button', { name: 'Apply' });
    await page.keyboard.press('Tab');
    await expect(cancel).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(apply).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(cancel).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#confirm')).toBeHidden();
    expect(await layout(sw)).toEqual(['Alpha', 'Beta']);

    await keys(page, ':w<CR>');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(apply).toBeFocused();
    await page.keyboard.press('Space');
    await expect(page.locator('#confirm')).toBeHidden();
    await expect.poll(() => layout(sw)).toEqual(['Alpha']);
  });

  test('Help can close from its button or Escape', async ({ openManager }) => {
    const page = await openManager();
    await keys(page, ':h<CR>');
    await page.keyboard.press('Tab');
    const close = page.getByRole('button', { name: 'Close', exact: true });
    await expect(close).toBeFocused();
    await page.keyboard.press('Space');
    await expect(page.locator('#help')).toBeHidden();
    await keys(page, ':h<CR>');
    await page.keyboard.press('Escape');
    await expect(page.locator('#help')).toBeHidden();
  });

  test('simple edits skip the dialog when set to, closing never does', async ({ sw, openTab, openManager }) => {
    await setSettings(sw, { confirm: 'simple' });
    await openTab('Alpha');
    await openTab('Beta');
    const page = await openManager();
    await keys(page, 'gg/Beta<CR>ddggP:w<CR>');
    await expect(page.locator('#message')).toContainText('Applied: moved 1');
    expect(await layout(sw)).toEqual(['Beta', 'Alpha']);
    await keys(page, 'gg/Alpha<CR>dd:w<CR>');
    await expect(page.locator('#confirm')).toBeVisible();
  });

  test('help scrolls with j and closes only on its keys', async ({ openManager }) => {
    const page = await openManager();
    await page.setViewportSize({ width: 900, height: 500 });
    await keys(page, ':h<CR>');
    await expect(page.locator('#help')).toBeVisible();
    await page.keyboard.press('x');
    await expect(page.locator('#help')).toBeVisible();
    await page.keyboard.press('Control+d');
    await expect.poll(() => page.locator('#help .dialog').evaluate((d) => d.scrollTop)).toBeGreaterThan(0);
    await keys(page, 'g?');
    await expect(page.locator('#help')).toBeHidden();
  });

  test(':set nu and :set rnu show line numbers', async ({ openTab, openManager }) => {
    await openTab('Alpha');
    await openTab('Beta');
    const page = await openManager();
    await keys(page, ':set nu<CR>');
    await expect(page.locator('.cm-lineNumbers .cm-gutterElement').filter({ hasText: /^3$/ })).toHaveCount(1);
    await keys(page, ':set rnu<CR>gg');
    await expect(page.locator('.cm-lineNumbers .cm-gutterElement').filter({ hasText: /^2$/ })).toHaveCount(1);
  });
});
