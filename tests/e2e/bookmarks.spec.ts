import type { Page, Worker } from '@playwright/test';
import { expect, keys, layout, test } from './fixtures';

/** Buffer lines with indentation and `|` for the tab character, without decorations. */
const buffer = (page: Page) =>
  page.locator('.cm-line').evaluateAll((els) =>
    els.map((el) => {
      const copy = el.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('.tb-sep').forEach((w) => w.replaceWith('|'));
      copy
        .querySelectorAll('.tb-icon, .tb-lock, .tb-fold, .tb-plus, .tb-sign, .tb-dup, .tb-warn-note, .tb-error-note, .tb-ghost-title')
        .forEach((w) => w.remove());
      return (copy.textContent ?? '').trimEnd();
    }),
  );

/**
 * Bookmarks bar: Work/ (Jira, CI), Reading/ (Vim tips), Weather. Returns the bar's title,
 * which depends on the platform ("Bookmarks Bar" on macOS, "Bookmarks bar" on Linux).
 */
async function seed(sw: Worker): Promise<string> {
  return sw.evaluate(async () => {
    const work = await chrome.bookmarks.create({ parentId: '1', title: 'Work' });
    await chrome.bookmarks.create({ parentId: work.id, title: 'Jira', url: 'https://jira.example.com/' });
    await chrome.bookmarks.create({ parentId: work.id, title: 'CI', url: 'https://ci.example.com/' });
    const reading = await chrome.bookmarks.create({ parentId: '1', title: 'Reading' });
    await chrome.bookmarks.create({ parentId: reading.id, title: 'Vim tips', url: 'https://vim.example.org/' });
    await chrome.bookmarks.create({ parentId: '1', title: 'Weather', url: 'https://weather.example.com/' });
    return (await chrome.bookmarks.get('1'))[0]!.title;
  });
}

/** The bookmarks bar as indented titles. */
async function bar(sw: Worker): Promise<string[]> {
  return sw.evaluate(async () => {
    const out: string[] = [];
    const walk = (nodes: chrome.bookmarks.BookmarkTreeNode[], depth: number) => {
      for (const n of nodes) {
        out.push('  '.repeat(depth) + (n.url ? n.title : `${n.title}/`));
        if (n.children) walk(n.children, depth + 1);
      }
    };
    const [root] = await chrome.bookmarks.getSubTree('1');
    walk(root!.children ?? [], 0);
    return out;
  });
}

async function writeAndConfirm(page: Page, command = ':w<CR>') {
  await keys(page, command);
  await expect(page.locator('#confirm')).toBeVisible();
  await page.keyboard.press('y');
  await expect(page.locator('#message')).toContainText('Applied');
}

async function openBookmarks(page: Page) {
  await keys(page, ':e bookmarks<CR>');
  await expect(page.locator('.tb-status .tb-name')).toHaveText('bookmarks');
}

test.describe('bookmark buffer', () => {
  test(':e bookmarks shows the tree with deeper folders folded; zR opens them', async ({ sw, openManager }) => {
    const top = await seed(sw);
    const page = await openManager();
    await openBookmarks(page);
    expect((await buffer(page)).slice(0, 4)).toEqual([`${top}/`, '    Work/', '    Reading/', '    Weather|https://weather.example.com/']);
    await expect(page.locator('.tb-fold')).toHaveCount(2);
    await keys(page, 'zR');
    expect((await buffer(page)).slice(0, 7)).toEqual([
      `${top}/`,
      '    Work/',
      '        Jira|https://jira.example.com/',
      '        CI|https://ci.example.com/',
      '    Reading/',
      '        Vim tips|https://vim.example.org/',
      '    Weather|https://weather.example.com/',
    ]);
    await keys(page, 'ggjzc');
    expect((await buffer(page))[2]).toBe('    Reading/');
  });

  test('renames, moves and creates bookmarks and folders on :w', async ({ sw, openManager }) => {
    await seed(sw);
    const page = await openManager();
    await openBookmarks(page);
    await keys(page, 'zR');
    // Rename the folder Reading, move Weather into it, add a folder with a bookmark.
    // A line opened with o after a folder is indented into it.
    await keys(page, '/Reading<CR>cwTo read<Esc>');
    await keys(page, '/Weather<CR>>>');
    await keys(page, 'ggo');
    await page.keyboard.type('News/');
    await keys(page, '<Esc>');
    await keys(page, 'o');
    await page.keyboard.type('Hacker News');
    await keys(page, '<Tab>');
    await page.keyboard.type('https://news.ycombinator.com/');
    await keys(page, '<Esc>');
    await writeAndConfirm(page);
    expect(await bar(sw)).toEqual(['News/', '  Hacker News', 'Work/', '  Jira', '  CI', 'To read/', '  Vim tips', '  Weather']);
  });

  test('dd on a closed folder deletes it with its contents; :undowrite brings them back', async ({ sw, openManager }) => {
    await seed(sw);
    const page = await openManager();
    await openBookmarks(page);
    await keys(page, 'ggjdd');
    expect((await buffer(page))[1]).toBe('    Reading/');
    await keys(page, ':w<CR>');
    await expect(page.locator('#confirm')).toContainText('Work/ (2 bookmarks)');
    await page.keyboard.press('y');
    await expect(page.locator('#message')).toContainText(':undowrite');
    expect(await bar(sw)).toEqual(['Reading/', '  Vim tips', 'Weather']);

    await keys(page, ':undowrite<CR>');
    await expect(page.locator('#message')).toContainText('Restored 2 bookmarks');
    await writeAndConfirm(page);
    expect(await bar(sw)).toEqual(['Reading/', '  Vim tips', 'Weather', 'Work/', '  Jira', '  CI']);
  });

  test('deleting an open folder line alone is refused', async ({ sw, openManager }) => {
    await seed(sw);
    const page = await openManager();
    await openBookmarks(page);
    await keys(page, 'zR/Reading<CR>dd:w<CR>');
    await expect(page.locator('#message')).toContainText('The folder Reading/ was deleted');
    expect(await bar(sw)).toContain('Reading/');
  });

  test('top folders and managed lines are protected', async ({ sw, openManager }) => {
    await seed(sw);
    const page = await openManager();
    await openBookmarks(page);
    await keys(page, 'ggAx<Esc>:w<CR>');
    await expect(page.locator('#message')).toContainText('The top folders cannot be renamed');
  });

  test('yy in tabs and p in bookmarks bookmarks a tab; the reverse opens a tab; :wa writes both', async ({ sw, site, openTab, openManager }) => {
    await seed(sw);
    await openTab('Alpha');
    const page = await openManager();
    await keys(page, '/Alpha<CR>yy');
    await openBookmarks(page);
    // ]p puts the line at the indentation of the cursor line.
    await keys(page, 'zR/Weather<CR>]p');
    expect(await buffer(page)).toContain(`    Alpha|${site}/Alpha`);
    await keys(page, '/Vim tips<CR>yy');
    await page.keyboard.press('Control+^');
    await expect(page.locator('.tb-status .tb-name')).toHaveText(/^tabspoon/);
    await keys(page, 'G]p');
    // Each buffer keeps its own unsaved edits; :wa writes both.
    await keys(page, ':wa<CR>');
    await expect(page.locator('#confirm')).toBeVisible();
    await page.keyboard.press('y');
    await expect(page.locator('#confirm')).toBeVisible();
    await page.keyboard.press('y');
    await expect(page.locator('#message')).toContainText('Applied');
    await expect.poll(async () => (await bar(sw)).at(-1)).toBe('Alpha');
    await expect.poll(async () => (await sw.evaluate(() => chrome.tabs.query({}))).some((t) => t.pendingUrl === 'https://vim.example.org/' || t.url === 'https://vim.example.org/')).toBe(true);
    await expect.poll(() => layout(sw)).toContain('Alpha');
  });

  test(':sort sorts siblings with their contents, folders first', async ({ sw, openManager }) => {
    const top = await seed(sw);
    const page = await openManager();
    await openBookmarks(page);
    await keys(page, 'zR:sort!<CR>');
    expect((await buffer(page)).slice(0, 7)).toEqual([
      `${top}/`,
      '    Work/',
      '        Jira|https://jira.example.com/',
      '        CI|https://ci.example.com/',
      '    Reading/',
      '        Vim tips|https://vim.example.org/',
      '    Weather|https://weather.example.com/',
    ]);
    await keys(page, ':sort<CR>');
    expect((await buffer(page)).slice(0, 7)).toEqual([
      `${top}/`,
      '    Reading/',
      '        Vim tips|https://vim.example.org/',
      '    Work/',
      '        CI|https://ci.example.com/',
      '        Jira|https://jira.example.com/',
      '    Weather|https://weather.example.com/',
    ]);
  });

  test(':e bookmarks/Work roots the buffer at a folder, and Tab completes the path', async ({ sw, openManager }) => {
    const top = await seed(sw);
    const page = await openManager();
    await openBookmarks(page);
    await keys(page, `:e bookmarks/${top}/W<Tab>`);
    await expect(page.locator('.cm-vim-panel input')).toHaveValue(`e bookmarks/${top}/Work`);
    await keys(page, '<CR>');
    await expect(page.locator('.tb-status .tb-name')).toHaveText('bookmarks/Work');
    expect(await buffer(page)).toEqual(['Work/', '    Jira|https://jira.example.com/', '    CI|https://ci.example.com/']);
  });

  test(':export saves an HTML bookmarks file', async ({ sw, openManager }) => {
    await seed(sw);
    const page = await openManager();
    await openBookmarks(page);
    const download = page.waitForEvent('download');
    await keys(page, ':export<CR>');
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^bookmarks-\d{4}-\d\d-\d\d\.html$/);
    const text = await (await file.createReadStream()).toArray();
    expect(Buffer.concat(text).toString()).toContain('<DT><A HREF="https://jira.example.com/"');
  });
});

/** Bugs found in the manual test of 2026-12-16. */
test.describe('bookmark buffer: regressions', () => {
  /** Console errors and uncaught exceptions on the page. */
  const watchErrors = (page: Page) => {
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    return errors;
  };

  // A reload replaces the editor state, and with it Vim's adapter, which must be wired again.
  test('dd on a closed fold still takes the whole fold after :w', async ({ sw, openManager }) => {
    await seed(sw);
    const page = await openManager();
    await openBookmarks(page);
    await keys(page, 'zR/Weather<CR>cwSunny<Esc>');
    await writeAndConfirm(page);
    await keys(page, 'gg/Work<CR>zcdd');
    expect(await buffer(page)).not.toContain('        Jira|https://jira.example.com/');
  });

  test('the mode indicator follows Vim after :w', async ({ sw, openManager }) => {
    await seed(sw);
    const page = await openManager();
    await openBookmarks(page);
    await keys(page, 'zR/Weather<CR>cwSunny<Esc>');
    await writeAndConfirm(page);
    await keys(page, 'v');
    await expect(page.locator('.tb-mode')).toHaveText('VISUAL', { timeout: 1000 });
  });

  // A buffer parked with Vim's panel open crashed the panel when brought back; afterwards `:`
  // no longer opened the command line and keys were typed as text.
  test('switching back after ]p keeps the editor working', async ({ sw, openTab, openManager }) => {
    await seed(sw);
    await openTab('Alpha');
    const page = await openManager();
    const errors = watchErrors(page);
    await openBookmarks(page);
    await page.keyboard.press('Control+^');
    await keys(page, 'jyy');
    await page.keyboard.press('Control+^');
    await keys(page, ']p');
    await page.keyboard.press('Control+^');
    await keys(page, ':');
    await expect(page.locator('.cm-vim-panel input')).toBeVisible({ timeout: 1000 });
    expect(errors.filter((e) => e.includes('crashed'))).toEqual([]);
  });

  test('switching buffers after an unknown ex command keeps the editor working', async ({ sw, openManager }) => {
    await seed(sw);
    const page = await openManager();
    const errors = watchErrors(page);
    await openBookmarks(page);
    await page.keyboard.press('Control+^');
    await keys(page, ':nosuchcmd<CR>');
    await page.keyboard.press('Control+^');
    await page.keyboard.press('Control+^');
    await keys(page, ':');
    await expect(page.locator('.cm-vim-panel input')).toBeVisible({ timeout: 1000 });
    expect(errors.filter((e) => e.includes('crashed'))).toEqual([]);
  });

  // Vim's jump list is global: a jump recorded in one buffer pointed past the end of the
  // other, and the failed jump typed the key into the buffer.
  test('G after switching from a longer bookmark buffer does not edit the tabs', async ({ sw, openTab, openManager }) => {
    await seed(sw);
    await openTab('Alpha');
    const page = await openManager();
    const errors = watchErrors(page);
    await openBookmarks(page);
    await keys(page, 'zRG');
    await page.keyboard.press('Control+^');
    await keys(page, 'G');
    await expect(page.locator('.tb-status .tb-name')).toHaveText('tabspoon', { timeout: 1000 });
    expect(errors.filter((e) => e.includes('RangeError'))).toEqual([]);
  });

  test('G after switching from tabs does not edit the bookmarks', async ({ sw, openTab, openManager }) => {
    await seed(sw);
    for (const t of ['Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon', 'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa']) await openTab(t);
    const page = await openManager();
    const errors = watchErrors(page);
    await keys(page, 'G');
    await keys(page, ':e bookmarks/Reading<CR>');
    await expect(page.locator('.tb-status .tb-name')).toHaveText('bookmarks/Reading');
    await keys(page, 'G');
    await expect(page.locator('.tb-status .tb-name')).toHaveText('bookmarks/Reading', { timeout: 1000 });
    expect(errors.filter((e) => e.includes('RangeError'))).toEqual([]);
  });

  // One u after cw left an empty folder name; a second u was needed.
  test('one u undoes a cw on a folder name', async ({ sw, openManager }) => {
    await seed(sw);
    const page = await openManager();
    await openBookmarks(page);
    await keys(page, '2G^cwJob<Esc>');
    expect((await buffer(page))[1]).toBe('    Job/');
    await keys(page, 'u');
    await expect.poll(async () => (await buffer(page))[1], { timeout: 1000 }).toBe('    Work/');
  });

  // Smaller issues from the same report.
  test('Tab completes bookmark folders before the bookmark buffer was opened', async ({ sw, openManager }) => {
    const top = await seed(sw);
    const page = await openManager();
    await keys(page, `:e bookmarks/${top}/W<Tab>`);
    await expect(page.locator('.cm-vim-panel input')).toHaveValue(`e bookmarks/${top}/Work`, { timeout: 1000 });
  });

  test(':sort in the bookmark buffer says what it did', async ({ sw, openManager }) => {
    await seed(sw);
    const page = await openManager();
    await openBookmarks(page);
    await keys(page, ':sort<CR>');
    await expect(page.locator('#message')).toContainText(/sort/i, { timeout: 1000 });
  });

  test('the stale notice with unsaved edits points to :e!, which is what works', async ({ sw, openManager }) => {
    await seed(sw);
    const page = await openManager();
    await openBookmarks(page);
    await keys(page, 'zR/Weather<CR>cwSunny<Esc>');
    await sw.evaluate(() => chrome.bookmarks.create({ parentId: '1', title: 'Outside', url: 'https://outside.example.com/' }));
    await expect(page.locator('.tb-stale')).toBeVisible();
    await expect(page.locator('.tb-stale')).toContainText(':e!', { timeout: 1000 });
  });

  test('a change made outside keeps the folders that were closed', async ({ sw, openManager }) => {
    await seed(sw);
    const page = await openManager();
    await openBookmarks(page);
    await expect(page.locator('.tb-fold')).toHaveCount(2);
    await sw.evaluate(() => chrome.bookmarks.create({ parentId: '1', title: 'Outside', url: 'https://outside.example.com/' }));
    await expect.poll(async () => (await buffer(page)).some((l) => l.startsWith('    Outside'))).toBe(true);
    await expect(page.locator('.tb-fold')).toHaveCount(2);
  });

  test('o after an open folder indents the new line into it', async ({ sw, openManager }) => {
    await seed(sw);
    const page = await openManager();
    await openBookmarks(page);
    await keys(page, 'zR/Reading<CR>oNews|https://news.example.com/<Esc>');
    expect((await buffer(page))[5]).toBe('        News|https://news.example.com/');
  });

  test('I and spaces indent the line', async ({ sw, openManager }) => {
    const top = await seed(sw);
    const page = await openManager();
    await openBookmarks(page);
    await keys(page, 'zR/Weather<CR>I    <Esc>:w<CR>');
    await expect(page.locator('#confirm')).toContainText(`Weather: ${top} → ${top}/Reading`);
  });

  test('a denied permission leaves the tab buffer and says how to ask again', async ({ openManager }) => {
    const page = await openManager();
    await page.evaluate(() => {
      chrome.permissions.contains = async () => false;
      chrome.permissions.request = async () => false;
    });
    await keys(page, ':e bookmarks<CR>');
    await expect(page.locator('#message')).toContainText('needs permission to read and change your bookmarks');
    await expect(page.locator('.tb-status .tb-name')).toHaveText('tabspoon');
  });

  test.describe('at 1100 px', () => {
    test.use({ viewport: { width: 1100, height: 700 } });

    test('the status line keeps the stale notice in view', async ({ sw, openManager }) => {
      await seed(sw);
      const page = await openManager();
      await openBookmarks(page);
      await keys(page, 'zR/Weather<CR>cwSunny<Esc>');
      await sw.evaluate(() => chrome.bookmarks.create({ parentId: '1', title: 'Outside', url: 'https://outside.example.com/' }));
      await expect(page.locator('.tb-stale')).toBeVisible();
      // Only the key hints may be cut, with an ellipsis; everything else fits.
      const cut = await page.locator('.tb-status, .tb-status-left, .tb-status-left > :not(.tb-hints), .tb-status-right').evaluateAll((els) =>
        els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className),
      );
      expect(cut).toEqual([]);
    });

    test('error notes wrap within the window and do not move the text', async ({ sw, openManager }) => {
      await seed(sw);
      const page = await openManager();
      await openBookmarks(page);
      await keys(page, 'zR');
      const before = (await page.locator('.tb-folder-icon').nth(1).boundingBox())!;
      await keys(page, '/Reading<CR>dd:w<CR>');
      const note = page.locator('.tb-error-note');
      await expect(note).toContainText('was deleted');
      const box = (await note.boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(1100);
      expect((await page.locator('.tb-folder-icon').nth(1).boundingBox())!.x).toBe(before.x);
    });

    test('a long URL stays within the editor until the cursor is on its line', async ({ sw, openManager }) => {
      await seed(sw);
      await sw.evaluate(() =>
        chrome.bookmarks.create({ parentId: '1', title: 'Long', url: `https://long.example.com/${'segment/'.repeat(40)}` }),
      );
      const page = await openManager();
      await openBookmarks(page);
      const content = (await page.locator('.cm-content').boundingBox())!;
      expect(content.x + content.width).toBeLessThanOrEqual(1100);
      const long = page.locator('.cm-line', { hasText: 'long.example.com' });
      expect(await long.evaluate((el) => el.scrollWidth > el.clientWidth && getComputedStyle(el).textOverflow)).toBe('ellipsis');
    });
  });
});
