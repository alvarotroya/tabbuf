import { readFileSync } from 'node:fs';
import path from 'node:path';
import { outputDir } from './driver';
import { expect, test } from './fixtures';

// The shipping manifest: bookmarks is optional, asked for on the first :e bookmarks.

test('installing asks for no bookmarks permission', async ({ target }) => {
  const dir = path.join(outputDir('optional'), target === 'firefox' ? 'firefox-mv3' : 'chrome-mv3');
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  expect(manifest.permissions).not.toContain('bookmarks');
  expect(manifest.optional_permissions).toEqual(['bookmarks']);
});

test('a denied permission leaves the tab buffer and says how to ask again', async ({ driver }) => {
  await driver.seedTabs(['Alpha']);
  await driver.openManager();
  await driver.inEditor(() => {
    const asked: boolean[] = [];
    (window as unknown as { asked: boolean[] }).asked = asked;
    chrome.permissions.request = (async () => {
      asked.push(navigator.userActivation.isActive);
      return false;
    }) as typeof chrome.permissions.request;
  }, undefined);
  await driver.keys(':e bookmarks<CR>');
  await expect.poll(() => driver.text('#message')).toContain('Tabspoon needs permission to read and change your bookmarks. :e bookmarks asks again');
  expect(await driver.text('.tb-status .tb-name')).toBe('tabspoon');
  // Asked once, from the key press, while it still counts as user input.
  expect(await driver.inEditor(() => (window as unknown as { asked: boolean[] }).asked, undefined)).toEqual([true]);
});

test('a granted permission opens the bookmark buffer and is not asked for again', async ({ driver, target }) => {
  test.skip(target !== 'firefox', 'Only Firefox can grant an optional permission without a person');
  await driver.seedTabs(['Alpha']);
  await driver.openManager();
  await driver.inEditor(() => {
    const w = window as unknown as { asked: number };
    w.asked = 0;
    const request = chrome.permissions.request.bind(chrome.permissions);
    chrome.permissions.request = ((p: chrome.permissions.Permissions) => {
      w.asked++;
      return request(p);
    }) as typeof chrome.permissions.request;
  }, undefined);
  // Firefox refuses permissions.request outside a user input handler, so this also checks
  // that the request is made from the key press.
  await driver.keys(':e bookmarks<CR>');
  await expect.poll(() => driver.text('.tb-status .tb-name')).toBe('bookmarks');
  await driver.keys(':e tabs<CR>:e bookmarks/Bookmarks Menu<CR>');
  await expect.poll(() => driver.text('.tb-status .tb-name')).toBe('bookmarks/Bookmarks Menu');
  expect(await driver.inEditor(() => (window as unknown as { asked: number }).asked, undefined)).toBe(1);
});
