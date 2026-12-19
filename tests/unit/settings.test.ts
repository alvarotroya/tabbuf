import { describe, expect, it } from 'vitest';

// An in-memory chrome.storage.local whose reads and writes resolve on a later task, as Chrome's do.
const store: Record<string, unknown> = {};
const later = () => new Promise((r) => setTimeout(r, 1));
(globalThis as { chrome?: unknown }).chrome = {
  storage: {
    local: {
      get: async (key: string) => {
        await later();
        return { [key]: structuredClone(store[key]) };
      },
      set: async (items: Record<string, unknown>) => {
        await later();
        Object.assign(store, structuredClone(items));
      },
    },
  },
};

const { DEFAULTS, loadSettings, normalizeSettings, saveSettings } = await import('../../src/settings');

describe('normalizeSettings', () => {
  it('gives the defaults for nothing stored, or something that is not an object', () => {
    for (const raw of [undefined, null, 'settings', 3, []]) expect(normalizeSettings(raw)).toEqual(DEFAULTS);
  });

  it('keeps valid values', () => {
    const valid = {
      openIn: 'popup',
      theme: 'system',
      customCss: 'body { color: red }',
      density: 'compact',
      showUrls: { tab: false, popup: true },
      showTitles: { tab: false, popup: false },
      bookmarkView: 'urls',
      confirm: 'simple',
      seenHelp: true,
    };
    expect(normalizeSettings(valid)).toEqual(valid);
  });

  // #45: openIn, customCss, showUrls and showTitles were taken as stored.
  it('replaces each invalid field with its default and drops unknown fields', () => {
    const settings = normalizeSettings({
      openIn: 'window',
      theme: 'no-such-theme',
      customCss: 42,
      density: 'tiny',
      showUrls: { tab: 'yes' },
      showTitles: 'all',
      bookmarkView: 'tree',
      confirm: 'never',
      seenHelp: 'true',
      legacy: 1,
    });
    expect(settings).toEqual(DEFAULTS);
  });

  it('fills in a partly stored per-editor field', () => {
    expect(normalizeSettings({ showUrls: { popup: true } }).showUrls).toEqual({ tab: DEFAULTS.showUrls.tab, popup: true });
  });
});

describe('saveSettings', () => {
  it('keeps both of two saves made together', async () => {
    await Promise.all([saveSettings({ density: 'compact' }), saveSettings({ confirm: 'simple' })]);
    const settings = await loadSettings();
    expect(settings.density).toBe('compact');
    expect(settings.confirm).toBe('simple');
  });

  it('goes on after a failed save', async () => {
    const local = (chrome.storage as unknown as { local: { set: (items: object) => Promise<void> } }).local;
    const set = local.set;
    local.set = async () => {
      throw new Error('quota');
    };
    await expect(saveSettings({ seenHelp: true })).rejects.toThrow('quota');
    local.set = set;
    await saveSettings({ openIn: 'popup' });
    expect((await loadSettings()).openIn).toBe('popup');
  });
});
