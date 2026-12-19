// @vitest-environment jsdom
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { getCM, vim } from '@replit/codemirror-vim';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// A fake of the chrome events watchWindow listens to; `fire` calls every listener of one.
type Listener = (...args: unknown[]) => void;
const listeners = new Map<string, Listener[]>();
const event = (name: string) => ({ addListener: (fn: Listener) => listeners.set(name, [...(listeners.get(name) ?? []), fn]) });
const fire = (name: string, ...args: unknown[]) => {
  for (const fn of listeners.get(name) ?? []) fn(...args);
};
(globalThis as { chrome?: unknown }).chrome = {
  runtime: { getURL: (p: string) => `chrome-extension://test${p}` },
  tabs: Object.fromEntries(['onCreated', 'onRemoved', 'onMoved', 'onAttached', 'onDetached', 'onUpdated'].map((n) => [n, event(`tabs.${n}`)])),
  tabGroups: Object.fromEntries(['onCreated', 'onUpdated', 'onRemoved'].map((n) => [n, event(`tabGroups.${n}`)])),
  windows: { onRemoved: event('windows.onRemoved') },
};

const reload = vi.fn(async () => {});
vi.mock('../../src/editor/tabs/buffer', () => ({ reload }));

const { EditorApp } = await import('../../src/editor/state');
const { watchMode, vimIdle } = await import('../../src/editor/vim');
const { watchWindow } = await import('../../src/editor/watch');

beforeAll(() => {
  // jsdom has no layout; CodeMirror only needs these to exist.
  const rect = () => ({ left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} });
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = rect as () => DOMRect;
});

const doc = '/11 Example Domain\thttps://example.com/\n/12 Hacker News\thttps://news.ycombinator.com/';
let app: InstanceType<typeof EditorApp>;

beforeEach(() => {
  vi.useFakeTimers();
  listeners.clear();
  reload.mockClear();
  app = new EditorApp('', document);
  app.windowId = 1;
  app.renderedTexts = [doc];
  app.view = new EditorView({ parent: document.body, state: EditorState.create({ doc, extensions: [vim({ status: false })] }) });
  watchMode(app);
  watchWindow(app);
});

afterEach(() => {
  app.view.destroy();
  vi.useRealTimers();
});

/** Types keys as the user does, so Vim reports them as pending; in the prompt, into its input. */
const keys = (...list: string[]) => {
  for (const key of list) {
    const dialog = getCM(app.view)!.state.dialog as HTMLElement | null;
    const target = dialog?.querySelector('input') ?? app.view.contentDOM;
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  }
};
/** A background tab in the window changed its title. */
const titleChanged = () => {
  fire('tabs.onUpdated', 5, { title: 'New title' }, { windowId: 1 });
  vi.advanceTimersByTime(200);
};

describe('watching the window', () => {
  it('reloads an unedited buffer in normal mode', () => {
    expect(vimIdle(app)).toBe(true);
    titleChanged();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(app.stale).toBe(false);
  });

  it('ignores other windows', () => {
    fire('tabs.onUpdated', 5, { title: 'New title' }, { windowId: 2 });
    vi.advanceTimersByTime(200);
    expect(reload).not.toHaveBeenCalled();
  });

  // #42: the reload swapped the editor state, which closed the prompt being typed in.
  it('leaves an open : prompt alone and reloads once it closes', () => {
    keys(':');
    expect(getCM(app.view)!.state.dialog).toBeTruthy();
    expect(vimIdle(app)).toBe(false);
    titleChanged();
    expect(reload).not.toHaveBeenCalled();
    expect(app.stale).toBe(true);
    expect(getCM(app.view)!.state.dialog).toBeTruthy();

    keys('Escape');
    expect(vimIdle(app)).toBe(true);
    vi.advanceTimersByTime(200);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('waits for a pending operator or count', () => {
    keys('2', 'd');
    expect(app.pendingKeys).not.toBe('');
    titleChanged();
    expect(reload).not.toHaveBeenCalled();
    expect(app.stale).toBe(true);

    keys('Escape');
    vi.advanceTimersByTime(200);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('marks an edited buffer stale and does not reload it', () => {
    app.view.dispatch({ changes: { from: 4, insert: 'X' } });
    titleChanged();
    expect(reload).not.toHaveBeenCalled();
    expect(app.stale).toBe(true);
  });

  // #44: events while a write was busy (its confirmation dialog open) were dropped.
  it('marks the buffer stale for changes during a write', () => {
    app.busy = true;
    fire('tabs.onRemoved', 5, { windowId: 1 });
    vi.advanceTimersByTime(200);
    expect(app.stale).toBe(true);
    expect(reload).not.toHaveBeenCalled();
  });

  it('marks the buffer stale when a write starts before a pending reload runs', () => {
    fire('tabs.onRemoved', 5, { windowId: 1 });
    app.busy = true;
    vi.advanceTimersByTime(200);
    expect(app.stale).toBe(true);
    expect(reload).not.toHaveBeenCalled();
  });
});
