import { bufferText, expect, group, keys, layout, openPopup, setSettings, tabs, test, triggerShortcut } from './fixtures';

test('replacing every tab with URLs keeps the window', async ({ context, sw, openTab, site }) => {
  await openTab('Alpha');
  await openTab('Beta');
  const page = await openPopup(context, sw);
  // Also close the initial about:blank tab: every existing line goes.
  await keys(page, `ggdGi${site.replace('http://', '')}/Delta<Esc>:w<CR>`);
  await expect(page.locator('#confirm-body')).toContainText('Close (3)');
  await page.keyboard.press('y');
  await expect.poll(() => layout(sw)).toEqual(['Delta']);
});

test('closing every tab warns that the window closes', async ({ context, sw, openTab }) => {
  await openTab('Alpha');
  const page = await openPopup(context, sw);
  await keys(page, 'ggdG:w<CR>');
  await expect(page.locator('#confirm-body')).toContainText('the window closes too');
  await page.keyboard.press('n');
});

test('writing is refused when the window was rearranged meanwhile; :w! forces', async ({ sw, openTab, openManager }) => {
  await openTab('Alpha');
  await openTab('Beta');
  await group(sw, ['Alpha', 'Beta'], 'Orig');
  const page = await openManager();
  await keys(page, 'gg/Beta<CR>dd');
  await sw.evaluate(async () => {
    const [g] = await chrome.tabGroups.query({ title: 'Orig' });
    await chrome.tabGroups.update(g!.id, { title: 'Renamed', color: 'red' });
  });
  await expect(page.locator('.tb-status')).toContainText('window changed');
  await keys(page, ':w<CR>');
  await expect(page.locator('#message')).toContainText('W11');
  await keys(page, ':w!<CR>');
  await page.keyboard.press('y');
  await expect(page.locator('#message')).toContainText('Applied');
  // Only the edit is applied; the rename made in Chrome stays.
  expect(await layout(sw)).toEqual(['[Renamed] Alpha']);
});

test('tabs opened meanwhile keep their place during a reorder', async ({ sw, openTab, openManager }) => {
  await openTab('Alpha');
  await openTab('Beta');
  const page = await openManager();
  await keys(page, 'gg/Alpha<CR>ddp');
  const late = await openTab('Late');
  await sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ title: 'Late' });
    await chrome.tabs.update(t!.id!, { pinned: true });
  });
  // The edited buffer is marked stale, not reloaded.
  await expect(page.locator('.tb-stale')).toBeVisible();
  await keys(page, ':w<CR>y');
  await expect(page.locator('#message')).toContainText('Applied');
  expect(await layout(sw)).toEqual(['Late', 'Beta', 'Alpha']);
});

test('a tab closed while the dialog is open does not stop the other closes', async ({ sw, openTab, openManager }) => {
  await openTab('Alpha');
  await openTab('Beta');
  await openTab('Gamma');
  const page = await openManager();
  await keys(page, 'gg/Alpha<CR>3dd:w<CR>');
  await expect(page.locator('#confirm')).toBeVisible();
  await sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ title: 'Beta' });
    await chrome.tabs.remove(t!.id!);
  });
  await page.keyboard.press('y');
  await expect(page.locator('#message')).toContainText('Applied');
  expect(await layout(sw)).toEqual([]);
});

test('the cursor stays on a group header when the buffer refreshes', async ({ sw, openTab, openManager }) => {
  await openTab('Alpha');
  await openTab('Beta');
  await group(sw, ['Beta'], 'Research');
  const page = await openManager();
  await keys(page, 'gg/Research<CR>');
  await openTab('Late');
  await expect.poll(async () => (await bufferText(page)).join()).toContain('Late');
  await keys(page, 'cwFound<Esc>');
  expect((await bufferText(page)).join()).toContain('## Found');
});

test('a tab titled with ## stays a tab', async ({ sw, openTab, openManager }) => {
  await openTab('## Notes');
  await openTab('Beta');
  const page = await openManager();
  await keys(page, 'gg/Beta<CR>dd:w<CR>y');
  await expect(page.locator('#message')).toContainText('Applied: closed 1');
  expect(await layout(sw)).toEqual(['## Notes']);
});

test('the shortcut in another window keeps unsaved popup edits', async ({ context, sw, openTab }) => {
  await openTab('Alpha');
  const page = await openPopup(context, sw);
  await keys(page, 'dd');
  await sw.evaluate(async (url) => {
    await chrome.windows.create({ url });
  }, (await tabs(sw)).find((t) => t.title === 'Alpha')!.url.replace('Alpha', 'Other'));
  await expect.poll(async () => (await tabs(sw)).some((t) => t.title === 'Other')).toBe(true);
  await triggerShortcut(sw, 'Other');
  await expect(page.locator('#message')).toContainText('Unsaved changes for the previous window');
  await expect(page.locator('.tb-name')).toHaveText('tabspoon [+]');
});

test('two quick opens create one popup', async ({ sw, openTab }) => {
  await setSettings(sw, { openIn: 'popup' });
  await openTab('Alpha');
  await sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ title: 'Alpha' });
    const open = globalThis.openManager;
    await Promise.all([open(t!.windowId), open(t!.windowId)]);
  });
  const popups = await sw.evaluate(async () => (await chrome.windows.getAll({ windowTypes: ['popup'] })).length);
  expect(popups).toBe(1);
});

test('closing every tab from the editor tab leaves an empty, unmodified buffer', async ({ sw, openTab, openManager }) => {
  await openTab('Alpha');
  await openTab('Beta');
  const page = await openManager();
  await keys(page, 'ggdG:w<CR>');
  await page.keyboard.press('y');
  await expect(page.locator('#message')).toContainText('Applied');
  await expect(page.locator('.tb-name')).toHaveText('tabspoon');
  expect(await layout(sw)).toEqual([]);
});

test(':m moves a closed group with all its tabs', async ({ sw, openTab, openManager }) => {
  for (const t of ['Alpha', 'Beta', 'Gamma']) await openTab(t);
  await group(sw, ['Beta', 'Gamma'], 'Work');
  const page = await openManager();
  await keys(page, 'gg/Work<CR>za:m 0<CR>:w<CR>');
  await page.keyboard.press('y');
  await expect(page.locator('#message')).toContainText('Applied');
  expect(await layout(sw)).toEqual(['[Work] Beta', '[Work] Gamma', 'Alpha']);
});

// #42: a background tab changing its title reloaded the buffer, which closed the : prompt.
test('a title change while typing a : command waits for the prompt to close', async ({ openTab, openManager }) => {
  const alpha = await openTab('Alpha');
  const page = await openManager();
  await keys(page, ':set');
  await alpha.evaluate(() => (document.title = 'Alpha renamed'));
  // The change has arrived: the buffer is marked stale until the prompt closes.
  await expect(page.locator('.tb-stale')).toBeAttached();
  await expect(page.locator('.cm-vim-panel input')).toHaveValue('set');
  expect((await bufferText(page)).join('|')).not.toContain('Alpha renamed');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await bufferText(page)).join('|')).toContain('Alpha renamed');
});

// Found by the applyPlan property test: taking a group's last tab into a new group deletes
// the old group, which a later header in the same write still pointed at.
test('a group emptied earlier in the same write is recreated, without a failure', async ({ sw, openTab, openManager, site }) => {
  await openTab('Alpha');
  await openTab('Beta');
  await group(sw, ['Alpha', 'Beta'], 'Old', 'red');
  const page = await openManager();
  const host = site.replace('http://', '');
  // Alpha goes to a new group, Beta closes, and the Old header keeps only a new tab.
  await keys(page, `gg/Alpha<CR>ddggP>>O## New (blue)<Esc>/Beta<CR>dd/Old<CR>o${host}/Gamma<Esc>:w<CR>`);
  await page.keyboard.press('y');
  await expect(page.locator('#message')).toContainText('Applied');
  await expect.poll(() => layout(sw)).toEqual(['[New] Alpha', '[Old] Gamma']);
});
