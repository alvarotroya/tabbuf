// @vitest-environment jsdom
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { getCM, vim } from '@replit/codemirror-vim';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BookmarkNode } from '../../src/core/bookmarks/types';
import { FakeApi } from './fakes';

// chrome.bookmarks calls go to `api`; `fire` calls the change listeners.
type Listener = (...args: unknown[]) => void;
const listeners = new Map<string, Listener[]>();
const event = (name: string) => ({ addListener: (fn: Listener) => listeners.set(name, [...(listeners.get(name) ?? []), fn]) });
const fire = (name: string) => {
  for (const fn of listeners.get(name) ?? []) fn();
};
let api: FakeApi;
const storage = new Map<string, unknown>();
(globalThis as { chrome?: unknown }).chrome = {
  runtime: { getURL: (p: string) => `chrome-extension://test${p}` },
  storage: {
    local: {
      get: vi.fn(async (key: string) => ({ [key]: storage.get(key) })),
      set: vi.fn(async (items: Record<string, unknown>) => {
        for (const [k, v] of Object.entries(items)) storage.set(k, v);
      }),
    },
  },
  bookmarks: {
    ...Object.fromEntries((['getTree', 'getSubTree', 'update', 'remove', 'removeTree'] as const).map((m) => [m, (...a: never[]) => (api[m] as (...a: never[]) => unknown)(...a)])),
    ...Object.fromEntries(
      ['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onChildrenReordered', 'onImportBegan', 'onImportEnded'].map((n) => [n, event(n)]),
    ),
  },
};

const { EditorApp } = await import('../../src/editor/state');
const { BookmarkBuffer } = await import('../../src/editor/bookmarks/buffer');
const { swapState, vimIdle, whenVimIdle } = await import('../../src/editor/vim');

beforeAll(() => {
  // jsdom has no layout; CodeMirror only needs these to exist.
  const rect = () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} });
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = rect as () => DOMRect;
});

const named = (title: string): BookmarkNode => ({
  id: '0',
  title: '',
  children: [
    {
      id: '1',
      title: 'Bookmarks bar',
      children: [
        { id: '11', title, url: 'https://jira.example.com/' },
        { id: '12', title: 'Old', url: 'https://old.example.com/' },
      ],
    },
  ],
});

let app: InstanceType<typeof EditorApp>;
let buffer: InstanceType<typeof BookmarkBuffer>;
let reported: [string[], string | undefined][];

beforeEach(async () => {
  listeners.clear();
  storage.clear();
  reported = [];
  api = new FakeApi(named('Jira'));
  app = new EditorApp('', document);
  app.active = 'bookmarks';
  app.view = new EditorView({ parent: document.body, state: EditorState.create({ extensions: [vim({ status: false })] }) });
  buffer = new BookmarkBuffer(
    {
      view: () => app.view,
      active: () => true,
      makeState: (text, own) => EditorState.create({ doc: text, extensions: [vim({ status: false }), own] }),
      swapState: (state) => swapState(app, state),
      showMessage: () => {},
      confirm: async () => true,
      reportFailures: (failures, note) => void reported.push([failures, note]),
      rewrite: () => {},
      updateBar: () => {},
      jumpToLine: () => {},
      titleWidth: () => 80,
      tabs: () => undefined,
      initialView: () => 'both',
      saveView: () => {},
      openUrl: () => {},
      vimIdle: () => vimIdle(app),
      whenVimIdle: (fn) => whenVimIdle(app, fn),
    },
    () => {},
  );
  app.bookmarks = buffer;
  const state = await buffer.open();
  if (typeof state === 'string') throw new Error(state);
  swapState(app, state);
  vi.useFakeTimers();
});

afterEach(() => {
  app.view.destroy();
  vi.useRealTimers();
});

const text = () => app.view.state.doc.toString();
/** Types keys as the user does; in the prompt, into its input. */
const keys = (...list: string[]) => {
  for (const key of list) {
    const dialog = getCM(app.view)!.state.dialog as HTMLElement | null;
    const target = dialog?.querySelector('input') ?? app.view.contentDOM;
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }
};
/** The bookmark was renamed in the browser. */
const renamed = async () => {
  api = new FakeApi(named('Jira board'));
  fire('onChanged');
  await vi.advanceTimersByTimeAsync(200);
};

describe('watching the bookmarks', () => {
  it('re-renders an unedited buffer in normal mode', async () => {
    expect(text()).toContain('Jira\t');
    await renamed();
    expect(text()).toContain('Jira board\t');
    expect(buffer.stale).toBe(false);
  });

  // #42: the re-render swapped the editor state, which closed the prompt being typed in.
  it('leaves an open : prompt alone and re-renders once it closes', async () => {
    keys(':');
    expect(getCM(app.view)!.state.dialog).toBeTruthy();
    await renamed();
    expect(getCM(app.view)!.state.dialog).toBeTruthy();
    expect(text()).not.toContain('Jira board');
    expect(buffer.stale).toBe(true);

    keys('Escape');
    await vi.advanceTimersByTimeAsync(200);
    expect(text()).toContain('Jira board\t');
    expect(buffer.stale).toBe(false);
  });

  it('marks an edited buffer stale and keeps the edit', async () => {
    app.view.dispatch({ changes: { from: app.view.state.doc.length, insert: '\n    https://new.example.com/' } });
    const edited = text();
    await renamed();
    expect(text()).toBe(edited);
    expect(buffer.stale).toBe(true);
  });

  // #44: changes while a write was busy (its confirmation dialog open) were dropped.
  it('marks the buffer stale for changes during a write', async () => {
    buffer.busy = true;
    await renamed();
    expect(text()).not.toContain('Jira board');
    expect(buffer.stale).toBe(true);
  });

  it('marks the buffer stale when a write starts before a pending re-render runs', async () => {
    api = new FakeApi(named('Jira board'));
    fire('onChanged');
    buffer.busy = true;
    await vi.advanceTimersByTimeAsync(200);
    expect(text()).not.toContain('Jira board');
    expect(buffer.stale).toBe(true);
  });
});

// #48: a full journal dropped older :undowrite history; a write with a failure did not say so.
describe('writing the bookmarks', () => {
  it('reports dropped :undowrite history together with failed actions', async () => {
    storage.set('bookmarkJournal', [{ time: 1, removed: [] }]);
    vi.mocked(chrome.storage.local.set).mockRejectedValueOnce(new Error('QUOTA_BYTES quota exceeded'));
    vi.spyOn(api, 'update').mockRejectedValue(new Error("Can't find bookmark for id."));
    const lines = text().split('\n');
    app.view.dispatch({
      changes: { from: 0, to: app.view.state.doc.length, insert: lines.filter((l) => !l.includes('Old')).map((l) => l.replace('Jira\t', 'Jira 2\t')).join('\n') },
    });

    expect(await buffer.write()).toBe(false);
    expect(reported).toEqual([[["update Jira: Can't find bookmark for id."], '. Older :undowrite history was dropped: storage was full']]);
    expect((storage.get('bookmarkJournal') as unknown[]).length).toBe(1);
    expect(text()).not.toContain('Old');
  });
});
