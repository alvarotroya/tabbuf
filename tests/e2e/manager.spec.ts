import { bufferText, expect, group, keys, layout, tabs, test } from './fixtures';
import type { Page } from '@playwright/test';

async function setup(openTab: (t: string) => Promise<Page>, titles: string[]) {
  for (const t of titles) await openTab(t);
}

/** Moves the cursor to the line containing `text`. */
async function goTo(page: Page, text: string) {
  await keys(page, `gg/${text}<CR>`);
}

async function write(page: Page) {
  await keys(page, ':w<CR>');
  await expect(page.locator('#confirm')).toBeVisible();
  await page.keyboard.press('y');
  await expect(page.locator('#confirm')).toBeHidden();
  await expect(page.locator('#message')).toContainText('Applied');
}

test('renders tabs and groups, without the editor itself', async ({ sw, openTab, openManager }) => {
  await setup(openTab, ['Alpha', 'Beta', 'Gamma']);
  await group(sw, ['Beta', 'Gamma'], 'Research');
  const page = await openManager();
  const lines = await bufferText(page);
  expect(lines.map((l) => l.replace(/\n/g, ''))).toEqual([
    expect.stringContaining('about:blank'),
    expect.stringMatching(/^Alpha/),
    '## Research (blue)',
    expect.stringMatching(/^\s*Beta/),
    expect.stringMatching(/^\s*Gamma/),
  ]);
  await expect(page.locator('.tb-status')).toContainText('4 tabs · 1 group');
});

test('dd closes a tab after confirmation', async ({ sw, openTab, openManager }) => {
  await setup(openTab, ['Alpha', 'Beta', 'Gamma']);
  const page = await openManager();
  await goTo(page, 'Beta');
  await keys(page, 'dd');
  await expect(page.locator('.tb-name')).toHaveText('tabspoon [+]');
  await keys(page, ':w<CR>');
  await expect(page.locator('#confirm-body')).toContainText('Close (1)');
  await expect(page.locator('#confirm-body')).toContainText('Beta');
  await page.keyboard.press('y');
  await expect(page.locator('#message')).toContainText('Applied: closed 1');
  expect(await layout(sw)).toEqual(['Alpha', 'Gamma']);
  await expect(page.locator('.tb-name')).toHaveText('tabspoon');
});

test('cancelling the confirmation changes nothing', async ({ sw, openTab, openManager }) => {
  await setup(openTab, ['Alpha', 'Beta']);
  const page = await openManager();
  await goTo(page, 'Alpha');
  await keys(page, 'dd:w<CR>');
  await page.keyboard.press('n');
  await expect(page.locator('#message')).toHaveText('Cancelled');
  expect(await layout(sw)).toEqual(['Alpha', 'Beta']);
  await keys(page, 'u');
  await expect(page.locator('.tb-name')).toHaveText('tabspoon');
});

test('dd p reorders tabs', async ({ sw, openTab, openManager }) => {
  await setup(openTab, ['Alpha', 'Beta', 'Gamma']);
  const page = await openManager();
  await goTo(page, 'Alpha');
  await keys(page, 'ddjp');
  await write(page);
  expect(await layout(sw)).toEqual(['Beta', 'Gamma', 'Alpha']);
});

test('>> adds a tab to a group, << removes it', async ({ sw, openTab, openManager }) => {
  await setup(openTab, ['Alpha', 'Beta', 'Gamma']);
  await group(sw, ['Alpha', 'Beta'], 'Research');
  const page = await openManager();
  await goTo(page, 'Gamma');
  await keys(page, '>>');
  await goTo(page, 'Alpha');
  await keys(page, '<<');
  await write(page);
  // Alpha leaves the group, so it moves above it.
  expect(await layout(sw)).toEqual(['Alpha', '[Research] Beta', '[Research] Gamma']);
});

test('editing a header renames, recolours and collapses the group', async ({ sw, openTab, openManager }) => {
  await setup(openTab, ['Alpha', 'Beta']);
  await group(sw, ['Alpha', 'Beta'], 'Research');
  const page = await openManager();
  await goTo(page, 'Research');
  await keys(page, 'cwReading<Esc>f(ci(green, collapsed<Esc>');
  await keys(page, ':w<CR>');
  await expect(page.locator('#confirm-body')).toContainText('Rename: Research → Reading');
  await page.keyboard.press('Enter');
  await expect(page.locator('#message')).toContainText('Applied');
  const t = await tabs(sw);
  expect(t.find((x) => x.title === 'Alpha')!.group).toEqual({ title: 'Reading', color: 'green', collapsed: true });
});

test('a new header with indented tabs creates a group', async ({ sw, openTab, openManager }) => {
  await setup(openTab, ['Alpha', 'Beta', 'Gamma']);
  const page = await openManager();
  await goTo(page, 'Beta');
  await keys(page, 'O## Work (purple)<Esc>j>>j>>');
  await write(page);
  const t = await tabs(sw);
  expect(await layout(sw)).toEqual(['Alpha', '[Work] Beta', '[Work] Gamma']);
  expect(t.find((x) => x.title === 'Beta')!.group?.color).toBe('purple');
});

test('a URL line opens a tab and a pasted line duplicates one', async ({ sw, openTab, openManager, site }) => {
  await setup(openTab, ['Alpha']);
  const page = await openManager();
  await goTo(page, 'Alpha');
  await keys(page, `yypo${site.replace('http://', '')}/Delta<Esc>`);
  await write(page);
  await expect.poll(() => layout(sw)).toEqual(['Alpha', 'Alpha', 'Delta']);
});

test('edited tab titles are ignored, listed and restored', async ({ sw, openTab, openManager }) => {
  await setup(openTab, ['Alpha', 'Beta']);
  const page = await openManager();
  await goTo(page, 'Alpha');
  await keys(page, 'eaXX<Esc>');
  await expect(page.locator('.tb-warn-note')).toHaveText('title edits are ignored');
  await keys(page, 'jdd:w<CR>');
  await expect(page.locator('#confirm-body')).toContainText('Ignored');
  await expect(page.locator('#confirm-body')).toContainText('AlphaXX');
  await page.keyboard.press('y');
  await expect(page.locator('#message')).toContainText('Ignored 1 title edit');
  expect(await layout(sw)).toEqual(['Alpha']);
  expect((await bufferText(page)).join()).not.toContain('AlphaXX');
});

test('the cursor never enters the hidden id', async ({ openTab, openManager }) => {
  await setup(openTab, ['Alpha']);
  const page = await openManager();
  await goTo(page, 'Alpha');
  await keys(page, '0iX<Esc>');
  const lines = (await bufferText(page)).map((l) => l.replace(/\n/g, ''));
  expect(lines).toContainEqual(expect.stringMatching(/^XAlpha/));
});

test('Enter switches to the tab under the cursor', async ({ sw, openTab, openManager }) => {
  await setup(openTab, ['Alpha', 'Beta']);
  const page = await openManager();
  await goTo(page, 'Alpha');
  const closed = page.waitForEvent('close');
  await page.keyboard.press('Enter').catch(() => undefined);
  await closed;
  await expect
    .poll(async () => (await sw.evaluate(() => chrome.tabs.query({ active: true })))[0]?.title)
    .toBe('Alpha');
});

test('the buffer follows changes made outside while unmodified', async ({ openTab, openManager }) => {
  await setup(openTab, ['Alpha']);
  const page = await openManager();
  await openTab('Late');
  await expect.poll(async () => (await bufferText(page)).join()).toContain('Late');
});

test('outside changes during an edit are flagged, not applied', async ({ openTab, openManager }) => {
  await setup(openTab, ['Alpha']);
  const page = await openManager();
  await goTo(page, 'Alpha');
  await keys(page, 'dd');
  await openTab('Late');
  await expect(page.locator('.tb-status')).toContainText('window changed');
  expect((await bufferText(page)).join()).not.toContain('Late');
});

test(':q refuses to close with unsaved changes', async ({ openTab, openManager }) => {
  await setup(openTab, ['Alpha']);
  const page = await openManager();
  await goTo(page, 'Alpha');
  await keys(page, 'dd:q<CR>');
  await expect(page.locator('#message')).toContainText('E37');
});

test('g? shows help', async ({ openManager }) => {
  const page = await openManager();
  await keys(page, 'g?');
  await expect(page.locator('#help')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#help')).toBeHidden();
});

test('pinned tabs are marked and must stay on top', async ({ sw, openTab, openManager }) => {
  await setup(openTab, ['Alpha', 'Beta']);
  await sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ title: 'Beta' });
    await chrome.tabs.update(t!.id!, { pinned: true });
  });
  const page = await openManager();
  await expect(page.locator('.tb-pin')).toHaveCount(1);
  await keys(page, 'gg/Beta<CR>ddGp:w<CR>');
  await expect(page.locator('#message')).toContainText('Pinned tabs must stay above unpinned tabs');
  // dd and p are separate undo steps.
  await keys(page, 'uu');
  await expect(page.locator('.tb-name')).toHaveText('tabspoon');
  await keys(page, 'gg/Alpha<CR>dd:w<CR>y');
  await expect(page.locator('#message')).toContainText('Applied');
  expect(await layout(sw)).toEqual(['Beta']);
});
