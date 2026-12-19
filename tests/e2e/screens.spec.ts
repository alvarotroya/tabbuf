import { group, keys, openEditorTab, openPopup, setSettings, test } from './fixtures';

// Screenshots for manual checks of themes and layouts, saved under test-results/screens/.
// They assert nothing, so they run only in the `screens` project (pnpm test:screens), which CI
// runs on release pull requests and by hand.

for (const theme of ['light', 'tokyonight', 'catppuccin', 'kanagawa', 'rose-pine-dawn', 'gruvbox']) {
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
    for (const [width, height] of [[1680, 900], [1280, 800]] as const) {
      await page.setViewportSize({ width, height });
      // Two frames: CodeMirror measures and redraws for the new size.
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      if (width === 1680) await keys(page, 'Gonews.ycombinator.com<Esc>gg');
      await page.screenshot({ path: `test-results/screens/tab-${theme}-${width}.png` });
    }
  });
}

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
