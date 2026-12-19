import { afterEach, describe, expect, it, vi } from 'vitest';
import config from '../../wxt.config';

/** The manifest WXT generates for a browser, from wxt.config.ts. */
async function manifest(browser: 'chrome' | 'firefox') {
  const build = config.manifest as (env: { browser: string; command: string }) => Record<string, unknown>;
  return build({ browser, command: 'build' }) as { commands: Record<string, unknown> };
}

/**
 * Runs the background script against a fake `chrome` (an empty window, default settings) and
 * returns a way to fire a command and the editor pages it opens.
 */
async function startBackground() {
  let onCommand: ((command: string, tab?: { windowId: number }) => void) | undefined;
  const created: string[] = [];
  const listen = () => ({ addListener: () => undefined });
  vi.stubGlobal('chrome', {
    commands: { onCommand: { addListener: (fn: typeof onCommand) => (onCommand = fn) } },
    action: { onClicked: listen() },
    windows: {
      onRemoved: listen(),
      get: async (id: number) => ({ id, left: 0, top: 0, width: 1200, height: 800 }),
      create: async ({ url }: { url: string }) => {
        created.push(url);
        return { id: 99 };
      },
    },
    storage: {
      session: { get: async () => ({}), set: async () => undefined, remove: async () => undefined },
      local: { get: async () => ({}) },
      onChanged: listen(),
    },
    tabs: {
      query: async () => [],
      create: async ({ url }: { url: string }) => {
        created.push(url);
        return { id: 98 };
      },
    },
    runtime: { getURL: (path: string) => `chrome-extension://id${path}` },
  });
  vi.stubGlobal('defineBackground', (main: () => void) => main);
  vi.resetModules();
  const main = (await import('../../entrypoints/background')).default as unknown as () => void;
  main();
  if (!onCommand) throw new Error('the background script listens for no command');
  const run = async (command: string) => {
    onCommand!(command, { windowId: 7 });
    await vi.waitFor(() => expect(created.length).toBeGreaterThan(0), { timeout: 200 }).catch(() => undefined);
  };
  return { run, created };
}

describe('keyboard command', () => {
  afterEach(() => vi.unstubAllGlobals());

  for (const browser of ['chrome', 'firefox'] as const) {
    it(`the ${browser} manifest's command opens the editor`, async () => {
      const names = Object.keys((await manifest(browser)).commands);
      expect(names).toHaveLength(1);
      const { run, created } = await startBackground();
      await run(names[0]!);
      // Default settings open the editor as a tab of the window the command came from.
      expect(created).toEqual(['chrome-extension://id/manager.html']);
    });
  }

  it('another command name opens nothing', async () => {
    const { run, created } = await startBackground();
    await run('open-tabs');
    expect(created).toEqual([]);
  });
});
