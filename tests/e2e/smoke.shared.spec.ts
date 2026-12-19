import type { Driver } from './driver';
import { expect, test } from './fixtures';

// Runs in Chromium and in Firefox: only what both browsers support, through the driver.

async function write(driver: Driver, command = ':w<CR>') {
  await driver.keys(command);
  await expect.poll(() => driver.text('#confirm')).not.toBe('');
  await driver.keys('y');
  await expect.poll(() => driver.text('#message')).toContain('Applied');
}

/** Buffer lines that name one of `titles`, trimmed, without the URL. */
async function lines(driver: Driver, titles: string[]): Promise<string[]> {
  return (await driver.buffer()).map((l) => l.split('\t')[0]!.trim()).filter((l) => titles.some((t) => l.startsWith(t)) || l.startsWith('##'));
}

const ABC = ['Alpha', 'Beta', 'Gamma'];

test('the buffer lists the tabs of the window', async ({ driver }) => {
  await driver.seedTabs(ABC);
  await driver.openManager();
  expect(await lines(driver, ABC)).toEqual(ABC);
  await expect.poll(() => driver.text('.tb-status')).toContain('tabs');
});

test('dd and :w close a tab after confirmation', async ({ driver }) => {
  await driver.seedTabs(ABC);
  await driver.openManager();
  await driver.keys('gg/Beta<CR>dd');
  await write(driver);
  expect(await driver.readTabs()).toEqual(['Alpha', 'Gamma']);
});

test('moving lines moves tabs', async ({ driver }) => {
  await driver.seedTabs(ABC);
  await driver.openManager();
  await driver.keys('gg/Gamma<CR>ddgg/Alpha<CR>P');
  await write(driver);
  expect(await driver.readTabs()).toEqual(['Gamma', 'Alpha', 'Beta']);
});

test('a header and indented lines make a tab group', async ({ driver }) => {
  await driver.seedTabs(ABC);
  await driver.openManager();
  await driver.keys('gg/Beta<CR>O## Work (purple)<Esc>j>>j>>');
  await write(driver);
  expect(await driver.readTabs()).toEqual(['Alpha', '[Work] Beta', '[Work] Gamma']);
  const color = await driver.run(async () => (await chrome.tabGroups.query({}))[0]?.color, undefined);
  expect(color).toBe('purple');
});

test(':sort and :w reorder the tabs', async ({ driver }) => {
  await driver.seedTabs(['Beta', 'Gamma', 'Alpha']);
  await driver.openManager();
  await driver.keys(':sort<CR>');
  await write(driver);
  expect(await driver.readTabs()).toEqual(ABC);
});

test(':e bookmarks asks for nothing in the test build and writes new bookmarks', async ({ driver }) => {
  await driver.seedTabs(['Alpha']);
  await driver.openManager();
  await driver.keys(':e bookmarks<CR>');
  await expect.poll(() => driver.text('.tb-status .tb-name')).toBe('bookmarks');
  await driver.keys('ggoHacker News<Tab>https://news.ycombinator.com/<Esc>');
  await write(driver);
  const found = await driver.run(async (url) => (await chrome.bookmarks.search({ url })).map((b) => b.title), 'https://news.ycombinator.com/');
  expect(found).toEqual(['Hacker News']);
});

test('Firefox separators show as --- and stay in place on :sort', async ({ driver, target }) => {
  test.skip(target !== 'firefox', 'Chrome has no bookmark separators');
  await driver.run(async () => {
    const parentId = 'unfiled_____';
    await chrome.bookmarks.create({ parentId, title: 'Zebra', url: 'https://zebra.example.com/' });
    await chrome.bookmarks.create({ parentId, title: 'Apple', url: 'https://apple.example.com/' });
    await chrome.bookmarks.create({ parentId, type: 'separator' } as chrome.bookmarks.CreateDetails);
    await chrome.bookmarks.create({ parentId, title: 'Mango', url: 'https://mango.example.com/' });
  }, undefined);
  await driver.seedTabs(['Alpha']);
  await driver.openManager();
  await driver.keys(':e bookmarks<CR>');
  await expect.poll(() => driver.text('.tb-status .tb-name')).toBe('bookmarks');
  await driver.keys('zR:sort<CR>');
  await write(driver);
  const order = await driver.run(
    async () => (await chrome.bookmarks.getChildren('unfiled_____')).map((b) => (b as { type?: string }).type === 'separator' ? '---' : b.title),
    undefined,
  );
  expect(order).toEqual(['Apple', 'Zebra', '---', 'Mango']);
});

// #46: Firefox refused the URL only when applying, after the other actions had run.
test('Firefox refuses an about: page while planning, before anything changes', async ({ driver, target }) => {
  test.skip(target !== 'firefox', 'Chrome opens about: pages');
  await driver.seedTabs(ABC);
  await driver.openManager();
  await driver.keys('gg/Beta<CR>ddGoabout:config<Esc>:w<CR>');
  await expect.poll(() => driver.text('#message')).toContain('Firefox does not let extensions open about: pages: "about:config"');
  expect(await driver.readTabs()).toEqual(ABC);
});

test(':e switches between the tab and bookmark buffers without an error', async ({ driver }) => {
  await driver.seedTabs(['Alpha']);
  await driver.openManager();
  await driver.keys(':e bookmarks<CR>');
  await expect.poll(() => driver.text('.tb-status .tb-name')).toBe('bookmarks');
  await driver.keys(':e tabs<CR>');
  await expect.poll(() => driver.text('.tb-status .tb-name')).toBe('tabspoon');
  await new Promise((r) => setTimeout(r, 200));
  expect(await driver.text('#message')).toBe('Tabs');
  await driver.keys(':e #<CR>');
  await expect.poll(() => driver.text('.tb-status .tb-name')).toBe('bookmarks');
  await new Promise((r) => setTimeout(r, 200));
  expect(await driver.text('#message')).not.toContain('Error');
});
