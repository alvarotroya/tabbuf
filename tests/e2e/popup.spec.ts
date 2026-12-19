import { bufferText, expect, group, keys, layout, openPopup, setSettings, test } from './fixtures';

test('the popup edits the window it was opened from', async ({ context, sw, openTab }) => {
  await openTab('Alpha');
  await openTab('Beta');
  await openTab('Gamma');
  await group(sw, ['Beta', 'Gamma'], 'Research', 'cyan');
  const page = await openPopup(context, sw);
  const lines = (await bufferText(page)).join('|');
  expect(lines).toContain('Alpha');
  expect(lines).not.toContain('this page');
  // The cursor starts on the active tab.
  await keys(page, 'dd:wq<CR>');
  await page.keyboard.press('y');
  await page.waitForEvent('close');
  expect(await layout(sw)).toEqual(['Alpha', '[Research] Beta']);
});

test('the shortcut focuses the existing popup instead of opening another', async ({ context, sw, openTab }) => {
  await openTab('Alpha');
  await openPopup(context, sw);
  await sw.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: 'http://127.0.0.1/*' });
    await globalThis.openManager(tab!.windowId);
  });
  const popups = await sw.evaluate(async () => (await chrome.windows.getAll({ windowTypes: ['popup'] })).length);
  expect(popups).toBe(1);
});

test('q closes the popup', async ({ context, sw, openTab }) => {
  await openTab('Alpha');
  const page = await openPopup(context, sw);
  const closed = page.waitForEvent('close');
  // The window closes between key down and key up.
  await page.keyboard.press('q').catch(() => undefined);
  await closed;
});

// #57: help was marked seen when it opened, and losing focus closed the popup under it.
test('first-run help keeps the popup open on blur and is marked seen once closed', async ({ context, sw, openTab }) => {
  await openTab('Alpha');
  await setSettings(sw, { seenHelp: false });
  const page = await openPopup(context, sw);
  await expect(page.locator('#help')).toBeVisible();
  const seen = () => sw.evaluate(async () => ((await chrome.storage.local.get('settings')).settings as { seenHelp?: boolean } | undefined)?.seenHelp);
  expect(await seen()).toBe(false);
  // As if the user clicked another window while reading.
  await page.evaluate(() => {
    document.hasFocus = () => false;
    window.dispatchEvent(new Event('blur'));
  });
  // The blur handler checks after a 100 ms timer; one set now with the same delay runs after it.
  await page.evaluate(() => new Promise((r) => setTimeout(r, 100)));
  expect(page.isClosed()).toBe(false);
  await page.keyboard.press('q');
  await expect(page.locator('#help')).toBeHidden();
  await expect.poll(seen).toBe(true);
});

// #54: all key hints were hidden under 900px, and the popup window is 760px wide.
test('a narrow editor keeps the essential key hints', async ({ context, sw, openTab }) => {
  await openTab('Alpha');
  const page = await openPopup(context, sw);
  const shown = () => page.locator('.tb-hint:visible').allTextContents();
  await page.setViewportSize({ width: 760, height: 540 });
  await expect.poll(shown).toEqual([':w apply', 'g? help']);
  await page.setViewportSize({ width: 1200, height: 540 });
  await expect.poll(shown).toEqual([':w apply', 'q close', 'gd URLs', 'gD titles', 'g? help']);
});

// #60: help was cut off in the popup and the store screenshot; the bookmark keys now show
// only in the bookmark buffer, and the tab buffer points to them.
test('help in the tab buffer leaves out the bookmark keys', async ({ context, sw, openTab }) => {
  await openTab('Alpha');
  const page = await openPopup(context, sw);
  await keys(page, ':h<CR>');
  await expect(page.locator('#help .dialog')).toBeVisible();
  await expect(page.locator('#help h3', { hasText: 'Bookmarks' })).toBeHidden();
  await expect(page.locator('#help .help-tabs-only')).toBeVisible();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`screenshot (${scheme})`, async ({ context, sw, openTab }) => {
    for (const t of ['Inbox (3) - Mail', 'foo/bar: Pull request #42', 'oil.nvim README', 'Vimium wiki', 'Release notes']) {
      await openTab(t);
    }
    await group(sw, ['oil.nvim README', 'Vimium wiki'], 'Research', 'blue');
    const page = await openPopup(context, sw);
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 760, height: 480 });
    await keys(page, 'gg/Release<CR>>>');
    await keys(page, 'Onews.ycombinator.com<Esc>');
    await page.screenshot({ path: `test-results/screens/popup-${scheme}.png` });
    await keys(page, ':w<CR>');
    await page.screenshot({ path: `test-results/screens/confirm-${scheme}.png` });
  });
}
