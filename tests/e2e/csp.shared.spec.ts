import { expect, test } from './fixtures';

// The content security policy keeps custom CSS from loading anything remote, which could
// otherwise send tab URLs to a server through attribute selectors.
test('custom CSS cannot load remote images, fonts or stylesheets', async ({ driver, site, requests }) => {
  await driver.seedTabs(['Alpha']);
  const customCss = `@import url("${site}/leak-import.css");
@font-face { font-family: leak; src: url("${site}/leak-font.woff2"); }
.cm-content { background-image: url("${site}/leak-image.png"); font-family: leak, monospace; }`;
  await driver.run(async (css) => {
    const { settings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ settings: { ...(settings as object), customCss: css } });
  }, customCss);
  await driver.openManager();
  // The rule applies, so only the policy stops the requests.
  const background = await driver.inEditor(() => getComputedStyle(document.querySelector('.cm-content')!).backgroundImage, undefined);
  expect(background).toContain('leak-image.png');
  await new Promise((r) => setTimeout(r, 1000));
  expect(requests.filter((path) => path.startsWith('/leak'))).toEqual([]);
});
