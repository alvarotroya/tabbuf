import { history, historyKeymap, defaultKeymap, insertTab } from '@codemirror/commands';
import { Compartment, EditorSelection, EditorState, Prec, type Extension } from '@codemirror/state';
import { indentUnit } from '@codemirror/language';
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  keymap,
  lineNumbers,
  placeholder,
  showPanel,
  type Panel,
} from '@codemirror/view';
import { CodeMirror, Vim, getCM, vim } from '@replit/codemirror-vim';
import { parseLine } from '../../src/core/parse';
import { isSimple, planBuffer, readTabLine, rearrangedSince, type Change, type Plan } from '../../src/core/plan';
import { render, viewOf, viewOptions, type LineRef, type Rendered, type View } from '../../src/core/render';
import type { LineError, WindowState } from '../../src/core/types';
import { applyPlan } from '../../src/browser/apply';
import { POPUP_KEY, type PopupInfo, type PopupMessage } from '../../src/browser/popup';
import { readWindow } from '../../src/browser/state';
import {
  cleanUrls,
  dedupLines,
  detectView,
  duplicateKey,
  groupByDomain,
  moveLines,
  parseAddress,
  sortLines,
  switchView,
  type Lookup,
  type SortKey,
} from '../../src/core/transforms';
import { DEFAULTS, applyLook, loadSettings, onSettingsChanged, saveSettings, type Settings } from '../../src/settings';
import { SYSTEM_THEME, THEMES, themeById } from '../../src/themes';
import { folderPaths } from '../../src/core/bookmarks';
import { BookmarkBuffer } from './bookmarkBuffer';
import { bookmarkContext } from './bookmarkDecorations';
import { complete, cycle, type Item } from './complete';
import { foldCommands, foldedEnd, folding, openLineIndent } from './folding';
import { insertUndoGroups } from './undoGroups';
import { bufferExtensions, contextField, setContext, type DecorationContext } from './decorations';
import {
  appliedMessage,
  changeSections,
  confirmAnswer,
  dialogHandles,
  fitTitleWidth,
  helpCloses,
  plural,
  type Section,
  rewriteSpec,
  scrollAmount,
  uncaughtMessage,
} from './ui';

const params = new URLSearchParams(location.search);
const isPopup = params.has('window');

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const messageEl = $('message');
const confirmEl = $('confirm');
const confirmBody = $('confirm-body');
const helpEl = $('help');

let windowId: number;
let selfTabId: number | undefined;
/** The state the buffer was last rendered from. */
let base: WindowState;
let rendered: Rendered;
/** The buffer as rendered in each view; any of them counts as unmodified. */
let renderedTexts: string[] = [];
let view: EditorView;
let settings: Settings = DEFAULTS;
/** The view last chosen; the buffer itself decides after an undo, see bufferView. */
let chosenView: View = 'both';
let numbers: 'off' | 'absolute' | 'relative' = 'off';
const numbersCompartment = new Compartment();
let mode = 'normal';
let pendingKeys = '';
let statusDom: HTMLElement | undefined;
let busy = false;
let stale = false;
let closing = false;
let popupWindowId: number | undefined;
/** Tab mode: the tab to return to when the editor closes. */
let fromTabId = Number(params.get('from')) || undefined;

/** Which buffer is on screen. The other one keeps its state in `parkedTabs` or `bookmarks.parked`. */
let active: 'tabs' | 'bookmarks' = 'tabs';
let parkedTabs: EditorState | undefined;
let bookmarks: BookmarkBuffer;

/** The tab buffer's state, on screen or parked. */
function tabState(): EditorState {
  return active === 'tabs' ? view.state : parkedTabs!;
}

/** Whether the tab buffer has unsaved changes. */
function isModified(): boolean {
  return !renderedTexts.includes(tabState().doc.toString());
}

/** Whether either buffer has unsaved changes. */
function anyModified(): boolean {
  return isModified() || (bookmarks?.loaded === true && bookmarks.isModified());
}

/** The view the tab buffer is in, which follows undo and redo of a view switch. */
function bufferView(): View {
  return view ? detectView(tabState().doc.toString().split('\n'), rendered, chosenView) : chosenView;
}

const VIEW_NAMES: Record<View, string> = { both: 'titles+urls', titles: 'titles', urls: 'urls' };

function showMessage(text: string, kind: 'info' | 'error' = 'info') {
  messageEl.textContent = text;
  messageEl.classList.toggle('error', kind === 'error');
}


/** Counts for the status line: duplicate lines and lines whose URL was edited. */
function bufferStats(): { dup: number; edited: number } {
  const doc = view.state.doc;
  const urlView = bufferView() === 'urls';
  const counts = new Map<string, number>();
  let edited = 0;
  for (let i = 1; i <= doc.lines; i++) {
    const pl = parseLine(doc.line(i).text, i - 1);
    if ('message' in pl || pl.kind !== 'tab') continue;
    if (pl.id !== undefined) {
      const read = readTabLine(pl, rendered.titles.get(pl.id) ?? '', rendered.urls.get(pl.id), urlView);
      if (!('message' in read) && read.url !== undefined) edited++;
    }
    const lineUrl = urlView && pl.id !== undefined && rendered.urls.has(pl.id) ? pl.title : undefined;
    const url = pl.url || lineUrl || (pl.id !== undefined ? base.tabs.find((t) => t.id === pl.id)?.url : undefined);
    if (url) counts.set(duplicateKey(url), (counts.get(duplicateKey(url)) ?? 0) + 1);
  }
  let dup = 0;
  for (const n of counts.values()) if (n > 1) dup += n;
  return { dup, edited };
}

function updateBar() {
  if (!statusDom || !view) return;
  if (active === 'bookmarks') return updateBookmarkBar();
  const groups = new Set(base.tabs.map((t) => t.groupId).filter((g) => g !== -1)).size;
  const { dup, edited } = bufferStats();
  const line = view.state.doc.lineAt(view.state.selection.main.head).number;
  const span = (text: string, cls: string) => {
    const s = document.createElement('span');
    s.className = cls;
    s.textContent = text;
    return s;
  };
  const left = span('', 'tb-status-left');
  left.append(span(mode.toUpperCase(), `tb-mode tb-mode-${mode.split(' ')[0]}`));
  left.append(span(isModified() ? 'tabspoon [+]' : 'tabspoon', 'tb-name'));
  if (stale) left.append(span(`window changed · ${isModified() ? ':e! reloads, dropping your edits' : 'Ctrl-L reloads'}`, 'tb-stale'));
  left.append(span(VIEW_NAMES[bufferView()], 'tb-view'));
  const hints = span('', 'tb-hints');
  hints.innerHTML = '<kbd>:w</kbd> apply · <kbd>q</kbd> close · <kbd>gd</kbd> URLs · <kbd>gD</kbd> titles · <kbd>g?</kbd> help';
  left.append(hints);
  const parts = [plural(base.tabs.length, 'tab'), plural(groups, 'group')];
  if (dup) parts.push(`${dup} dup`);
  if (edited) parts.push(`~${edited}`);
  parts.push(`${line}/${view.state.doc.lines}`);
  const right = span(parts.join(' · '), 'tb-status-right');
  if (pendingKeys) right.prepend(span(pendingKeys, 'tb-pending'));
  statusDom.replaceChildren(left, right);
}

function statusSpan(text: string, cls: string) {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = text;
  return s;
}

function updateBookmarkBar() {
  const { bookmarks: count, folders, dup } = bookmarks.stats();
  const line = view.state.doc.lineAt(view.state.selection.main.head).number;
  const left = statusSpan('', 'tb-status-left');
  left.append(statusSpan(mode.toUpperCase(), `tb-mode tb-mode-${mode.split(' ')[0]}`));
  left.append(statusSpan(bookmarks.name() + (bookmarks.isModified() ? ' [+]' : ''), 'tb-name'));
  if (bookmarks.stale) {
    const how = bookmarks.isModified() ? ':e! reloads, dropping your edits' : 'Ctrl-L reloads';
    left.append(statusSpan(`bookmarks changed · ${how}`, 'tb-stale'));
  }
  left.append(statusSpan(VIEW_NAMES[bookmarks.bufferView()], 'tb-view'));
  const hints = statusSpan('', 'tb-hints');
  hints.innerHTML = '<kbd>:w</kbd> apply · <kbd>Ctrl-^</kbd> tabs · <kbd>za</kbd> fold · <kbd>g?</kbd> help';
  left.append(hints);
  const parts = [plural(count, 'bookmark'), plural(folders, 'folder')];
  if (dup) parts.push(`${dup} dup`);
  parts.push(`${line}/${view.state.doc.lines}`);
  const right = statusSpan(parts.join(' · '), 'tb-status-right');
  if (pendingKeys) right.prepend(statusSpan(pendingKeys, 'tb-pending'));
  statusDom!.replaceChildren(left, right);
}

const statusPanel = (): Panel => {
  const dom = document.createElement('div');
  dom.className = 'tb-status';
  dom.setAttribute('role', 'status');
  statusDom = dom;
  queueMicrotask(updateBar);
  return {
    dom,
    update: (u) => {
      if (u.docChanged || u.selectionSet) updateBar();
    },
  };
};

/** Widest title column for this window, up to --tb-title-width. */
function titleWidth(): number {
  const cap = Number.parseInt(getComputedStyle(document.documentElement).getPropertyValue('--tb-title-width')) || 80;
  return view ? fitTitleWidth(view.scrollDOM.clientWidth, view.defaultCharacterWidth, cap) : cap;
}

function context(errors: LineError[] = view?.state.field(contextField, false)?.errors ?? []): DecorationContext {
  return {
    tabs: new Map(base.tabs.map((t) => [t.id, t])),
    groups: new Map(base.groups.map((g) => [g.id, g])),
    titles: rendered.titles,
    urls: rendered.urls,
    errors,
    titleWidth: titleWidth(),
    view: bufferView(),
  };
}

function lineNumberExtension() {
  if (numbers === 'off') return [];
  if (numbers === 'absolute') return lineNumbers();
  return lineNumbers({
    formatNumber: (n, state) => {
      const current = state.doc.lineAt(state.selection.main.head).number;
      return String(n === current ? n : Math.abs(n - current));
    },
  });
}

function setNumbers(next: typeof numbers) {
  numbers = next;
  view.dispatch({ effects: numbersCompartment.reconfigure(lineNumberExtension()) });
}

/** The title column depends on the editor's width, known only after layout. */
const fitTitles = EditorView.updateListener.of((u) => {
  if (!u.geometryChanged) return;
  const width = titleWidth();
  const tabs = u.state.field(contextField, false);
  if (tabs && width !== tabs.titleWidth) queueMicrotask(() => view.dispatch({ effects: setContext.of(context()) }));
  const marks = u.state.field(bookmarkContext, false);
  if (marks && width !== marks.titleWidth) queueMicrotask(() => bookmarks.refreshContext());
});

/** Relative numbers depend on the cursor line; redraw them when it changes. */
const relativeNumbers = EditorView.updateListener.of((u) => {
  if (numbers !== 'relative' || !u.selectionSet) return;
  const before = u.startState.doc.lineAt(u.startState.selection.main.head).number;
  const after = u.state.doc.lineAt(u.state.selection.main.head).number;
  if (before !== after) queueMicrotask(() => setNumbers('relative'));
});

function refused(dropped: number, kept: number) {
  const what = active === 'tabs' ? 'tab' : 'bookmark';
  if (kept === 0) showMessage(`Refused: that edit would change a hidden ${what} id and point the line at another ${what}`, 'error');
  else showMessage(`Skipped ${plural(dropped, 'change')} inside hidden ${what} ids; made the other ${kept}`, 'error');
}

/** Tab id on the cursor line, or undefined. */
function cursorTabId(state: EditorState = view.state): number | undefined {
  const line = state.doc.lineAt(state.selection.main.head).text;
  const m = /^\s*\/(\d+) /.exec(line);
  return m ? Number(m[1]) : undefined;
}

interface CursorRef {
  ref?: LineRef;
  line: number;
  /** Column after the hidden prefix. */
  col?: number;
}

/** What the cursor is on, so it can stay there when the buffer is re-rendered. */
function cursorRef(): CursorRef {
  const state = view.state;
  const line = state.doc.lineAt(state.selection.main.head);
  const m = /^\s*\/([gb]?)(\d+) /.exec(line.text);
  const ref: LineRef | undefined = m && m[1] !== 'b' ? { kind: m[1] ? 'group' : 'tab', id: Number(m[2]) } : undefined;
  const col = state.selection.main.head - line.from - (m ? m[0].length : 0);
  return { ref, line: line.number - 1, col: Math.max(col, 0) };
}

function lineOf(r: Rendered, at: CursorRef): number {
  const i = at.ref ? r.lines.findIndex((l) => l.kind === at.ref!.kind && l.id === at.ref!.id) : -1;
  return i !== -1 ? i : Math.min(at.line, Math.max(r.lines.length - 1, 0));
}

function cursorAt(doc: EditorState['doc'], lineIndex: number, col = 0): number {
  const line = doc.line(Math.min(lineIndex + 1, doc.lines));
  const m = /^\s*\/[gb]?\d+ /.exec(line.text);
  const start = line.from + (m ? m[0].length : 0);
  return Math.min(start + col, Math.max(line.to - 1, start));
}

function createState(text: string, cursor: number): EditorState {
  return makeState(text, cursor, [
    EditorView.contentAttributes.of({ 'aria-label': 'Tabs buffer' }),
    placeholder('No other tabs in this window. Type a URL on a new line and :w to open it'),
    bufferExtensions(refused),
  ]);
}

/** A buffer's state: the editor shared by the tab and bookmark buffers, plus `own`. */
function makeState(text: string, cursor: number, own: Extension): EditorState {
  return EditorState.create({
    doc: text,
    selection: EditorSelection.cursor(cursor),
    extensions: [
      // Vim first: its plugin attaches view.cm, which the Vim panel needs when setState
      // brings back a parked buffer whose `:` panel was open.
      vim({ status: false }),
      insertUndoGroups(),
      showPanel.of(statusPanel),
      history(),
      indentUnit.of('    '),
      EditorState.tabSize.of(4),
      drawSelection(),
      highlightActiveLine(),
      Prec.highest(
        keymap.of([{ key: 'Tab', run: (v) => (getCM(v)?.state.vim?.insertMode ? insertTab(v) : false) }]),
      ),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      EditorView.contentAttributes.of({ spellcheck: 'false', autocapitalize: 'off' }),
      numbersCompartment.of(lineNumberExtension()),
      relativeNumbers,
      fitTitles,
      folding(),
      own,
      EditorView.updateListener.of((u) => {
        if (u.docChanged) {
          updateBar();
          if (messageEl.classList.contains('error')) showMessage('');
        }
      }),
    ],
  });
}

/** The target window without the editor's own tab, which is not part of the buffer. */
async function readTarget(): Promise<WindowState> {
  const state = await readWindow(windowId);
  return selfTabId === undefined ? state : { ...state, tabs: state.tabs.filter((t) => t.id !== selfTabId) };
}

/**
 * Re-read the window and show it. When the text changes the editor starts a new state,
 * which clears undo: undoing across a re-render would edit the wrong lines.
 */
async function reload({ fresh = false, keepTab }: { fresh?: boolean; keepTab?: number } = {}) {
  if (view && active !== 'tabs') {
    // The tab buffer is parked; it re-renders when it comes back on screen.
    stale = true;
    return;
  }
  const docBefore = view?.state.doc;
  const next = await readTarget();
  if (!fresh && view && view.state.doc !== docBefore) {
    // The user edited while the window was being read; keep their edit.
    stale = true;
    updateBar();
    return;
  }
  let at: CursorRef;
  if (keepTab !== undefined) at = { ref: { kind: 'tab', id: keepTab }, line: 0 };
  else if (view) at = cursorRef();
  else {
    const active = fromTabId ?? next.tabs.find((t) => t.active)?.id;
    at = { ref: active === undefined ? undefined : { kind: 'tab', id: active }, line: 0 };
  }
  // Keep the view, as switched or undone in the buffer.
  if (view && !fresh && view.state.doc.length > 0) chosenView = bufferView();
  base = next;
  renderedTexts = (['both', 'titles', 'urls'] as const).map((v) => render(base, viewOptions(v)).text);
  rendered = render(base, viewOptions(chosenView));
  stale = false;
  const line = lineOf(rendered, at);

  if (!view) {
    view = new EditorView({ parent: $('editor'), state: createState(rendered.text, 0) });
    watchMode();
  } else if (fresh || view.state.doc.toString() !== rendered.text) {
    swapState(createState(rendered.text, 0));
  }
  view.dispatch({
    effects: setContext.of(context()),
    selection: EditorSelection.cursor(cursorAt(view.state.doc, line, at.ref && keepTab === undefined ? at.col : 0)),
    scrollIntoView: true,
  });
  updateBar();
}

/** Follow Vim's mode and pending keys for the status line. */
function watchMode() {
  const cm = getCM(view);
  if (!cm) return;
  mode = 'normal';
  pendingKeys = '';
  // Linewise operators (dd, yy, >>) take a closed fold as a whole; see the Vim library patch.
  const hooks = cm as unknown as { foldedEnd: (line: number) => number; openLineIndent: (line: number, after: boolean) => string };
  hooks.foldedEnd = (line) => foldedEnd(view.state, line);
  // `o` after a folder or group header indents one level, as a child.
  hooks.openLineIndent = (line, after) =>
    openLineIndent(view.state, line, after, (text) => (active === 'bookmarks' ? bookmarks.isFolderLine(text) : /^\s*\/g\d+ /.test(text)));
  cm.on('vim-mode-change', (e: { mode: string; subMode?: string }) => {
    mode = e.mode + (e.subMode === 'linewise' ? ' line' : e.subMode === 'blockwise' ? ' block' : '');
    updateBar();
  });
  // Signalled after the key was handled; a finished command has cleared the status by then.
  cm.on('vim-keypress', () => {
    const state = cm.state.vim;
    pendingKeys = state && !state.insertMode ? (state.status ?? '') : '';
    updateBar();
  });
  cm.on('vim-command-done', () => {
    pendingKeys = '';
    updateBar();
  });
}

function confirm(p: Plan): Promise<boolean> {
  return confirmSections(`Apply ${plural(p.changes.length, 'change')}?`, changeSections(p));
}

function confirmSections(title: string, sections: Section[]): Promise<boolean> {
  confirmBody.replaceChildren();
  $('confirm-title').textContent = title;
  for (const [title, items, cls] of sections) {
    const h = document.createElement('h3');
    h.textContent = `${title} (${items.length})`;
    const ul = document.createElement('ul');
    if (cls) ul.className = cls;
    for (const item of items) {
      const li = document.createElement('li');
      li.textContent = item;
      li.title = item;
      ul.append(li);
    }
    confirmBody.append(h, ul);
  }
  return modal(confirmEl, confirmAnswer, (answer) => answer === 'yes');
}

/**
 * Show a dialog until `onKey` or a button with `data-answer` gives a result. Held keys are
 * ignored, so the Enter that confirmed `:w` cannot also confirm the dialog.
 */
function modal<T>(el: HTMLElement, onKey: (key: string, e: KeyboardEvent) => T | undefined, onButton?: (answer: string) => T): Promise<T> {
  el.hidden = false;
  const dialog = el.querySelector<HTMLElement>('.dialog')!;
  dialog.scrollTop = 0;
  dialog.focus();
  return new Promise((resolve) => {
    const finish = (result: T) => {
      window.removeEventListener('keydown', handler, true);
      el.removeEventListener('click', clicked);
      el.hidden = true;
      view.focus();
      resolve(result);
    };
    const handler = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!dialogHandles(e)) return;
      const result = onKey(e.key, e);
      if (result !== undefined) return finish(result);
      const amount = scrollAmount(e);
      if (amount === 'top') dialog.scrollTop = 0;
      else if (amount === 'bottom') dialog.scrollTop = dialog.scrollHeight;
      else if (amount !== undefined) dialog.scrollBy({ top: amount * dialog.clientHeight });
    };
    const clicked = (e: MouseEvent) => {
      const answer = (e.target as HTMLElement).closest<HTMLElement>('[data-answer]')?.dataset.answer;
      if (answer !== undefined && onButton) finish(onButton(answer));
      else if (e.target === el && onButton) finish(onButton('no'));
    };
    window.addEventListener('keydown', handler, true);
    el.addEventListener('click', clicked);
  });
}

function jumpToLine(line: number) {
  const doc = view.state.doc;
  view.dispatch({ selection: EditorSelection.cursor(cursorAt(doc, Math.min(line, doc.lines - 1))), scrollIntoView: true });
}

const reopenKey = /Mac/.test(navigator.platform) ? '⌘⇧T' : 'Ctrl+Shift+T';

async function write(force = false): Promise<boolean> {
  if (busy) return false;
  busy = true;
  try {
    let current: WindowState;
    try {
      current = await readTarget();
    } catch {
      showMessage('The window was closed', 'error');
      return false;
    }
    const result = planBuffer(
      base,
      { ...rendered, urlView: bufferView() === 'urls', bookmarkUrl: (id) => bookmarks.base?.nodes.get(id)?.url },
      view.state.doc.toString(),
      current,
    );
    if (!result.ok) {
      const { errors } = result;
      view.dispatch({ effects: setContext.of(context(errors)) });
      const first = errors[0]!;
      jumpToLine(first.line);
      showMessage(`${plural(errors.length, 'error')}. Line ${first.line + 1}: ${first.message}`, 'error');
      return false;
    }
    const p = result.plan;
    if (p.changes.length === 0 && p.warnings.length === 0) {
      if (p.ignored.length > 0) {
        await reload({ fresh: true, keepTab: cursorTabId() });
        showMessage('No changes. Tabs cannot be renamed, so the edited titles were restored');
      } else showMessage('No changes');
      return true;
    }
    if (!force && rearrangedSince(base, current)) {
      showMessage(
        'W11: The window was rearranged since the buffer was loaded. :e! reloads (drops your edits), :w! applies anyway',
        'error',
      );
      return false;
    }
    const skip = settings.confirm === 'simple' && isSimple(p);
    if (!skip && !(await confirm(p))) {
      showMessage('Cancelled');
      return false;
    }
    const keepTab = cursorTabId();
    const { failures } = await applyPlan(p, base, windowId, selfTabId);
    if (p.entries.length === 0) return true; // Every tab was closed, and with them the window.
    await reload({ fresh: true, keepTab });
    if (failures.length > 0) showMessage(`${failures.length} action(s) failed: ${failures.join('; ')}`, 'error');
    else showMessage(appliedMessage(p, reopenKey));
    return failures.length === 0;
  } finally {
    busy = false;
  }
}

function close(force = false): void {
  if (!force && anyModified()) {
    const which = isModified() ? (bookmarks.loaded && bookmarks.isModified() ? 'tabs and bookmarks' : 'tabs') : 'bookmarks';
    showMessage(`E37: No write since last change in ${which} (:wa writes both, add ! to discard)`, 'error');
    return;
  }
  closing = true;
  if (isPopup) window.close();
  else void closeTab();
}

/** Tab mode: go back to the tab the editor was opened from, then close the editor. */
async function closeTab(goTo = fromTabId) {
  if (goTo !== undefined) await chrome.tabs.update(goTo, { active: true }).catch(() => undefined);
  if (selfTabId !== undefined) await chrome.tabs.remove(selfTabId);
}

/** Enter on a bookmark: open it in a new tab, and close the editor unless something is unsaved. */
async function openBookmark(url: string) {
  const tab = await chrome.tabs.create({ windowId, url, active: true });
  if (anyModified()) return showMessage('Opened in a new tab. The editor stays open: there are unsaved changes');
  closing = true;
  if (isPopup) {
    await chrome.windows.update(windowId, { focused: true });
    window.close();
  } else await closeTab(tab.id);
}

/**
 * Put the tab or bookmark buffer on screen. The bookmark buffer is read, after asking for the
 * permission, the first time or when `path` names a folder to root it at.
 */
async function switchTo(name: 'tabs' | 'bookmarks', path?: string, force = false, quiet = false) {
  if (name === 'tabs') {
    if (active === 'tabs') return;
    active = 'tabs';
    bookmarks.parked = swapState(parkedTabs!);
    parkedTabs = undefined;
  } else if (!bookmarks.loaded || path !== undefined) {
    if (active === 'bookmarks' && bookmarks.isModified() && !force) {
      return showMessage('E37: No write since last change (add ! to override)', 'error');
    }
    showMessage('Asking for permission to read and change your bookmarks…');
    if (!(await bookmarks.permitted())) {
      return showMessage('Tabspoon needs permission to read and change your bookmarks. :e bookmarks asks again', 'error');
    }
    const state = await bookmarks.open(path || undefined);
    if (typeof state === 'string') return showMessage(state, 'error');
    const previous = swapState(state);
    if (active === 'tabs') parkedTabs = previous;
    active = 'bookmarks';
    view.dispatch({ selection: EditorSelection.cursor(cursorAt(view.state.doc, 0)) });
  } else {
    if (active === 'bookmarks') return;
    active = 'bookmarks';
    parkedTabs = swapState(bookmarks.parked!);
    bookmarks.parked = undefined;
  }
  updateBar();
  view.focus();
  if (!quiet) showMessage(active === 'tabs' ? 'Tabs' : `${bookmarks.name()}: Ctrl-^ goes back to tabs`);
  if (active === 'tabs' && stale && !isModified()) await reload();
}

/**
 * Replace the editor's state, as a buffer switch or a reload does, and return the one it had.
 * Vim's adapter is recreated by setState, so it is wired again here. Before that:
 * - Vim's `:` panel is closed: a state brought back with the panel marked open shows an
 *   empty panel, and `:` then has nowhere to put its input.
 * - Positions the old adapter tracks (the jump list) are dropped: they are offsets into the
 *   old document and would be read against the new one.
 */
function swapState(next: EditorState): EditorState {
  const cm = getCM(view);
  if (cm) {
    if (cm.state.dialog) {
      cm.state.dialog.remove();
      cm.state.dialog = null;
      CodeMirror.signal(cm, 'dialog');
    }
    for (const mark of Object.values((cm as unknown as { marks: Record<string, { offset: number | null }> }).marks)) mark.offset = null;
  }
  const previous = view.state;
  view.setState(next);
  watchMode();
  setNumbers(numbers);
  return previous;
}

function alternate() {
  void switchTo(active === 'tabs' ? 'bookmarks' : 'tabs');
}

/** :wa: write each buffer with unsaved changes, then come back to the one on screen. */
async function writeAll(force: boolean) {
  const start = active;
  const results: string[] = [];
  for (const name of ['tabs', 'bookmarks'] as const) {
    const modified = name === 'tabs' ? isModified() : bookmarks.loaded && bookmarks.isModified();
    if (!modified) continue;
    await switchTo(name, undefined, false, true);
    const ok = name === 'tabs' ? await write(force) : await bookmarks.write(force);
    // A failed write stays on screen with its errors.
    if (!ok) return false;
    results.push(`${name === 'tabs' ? 'Tabs' : 'Bookmarks'}: ${messageEl.textContent}`);
  }
  await switchTo(start, undefined, false, true);
  showMessage(results.length ? results.join(' · ') : 'No changes');
  return true;
}

async function goToTab() {
  const id = cursorTabId();
  if (id === undefined) return;
  try {
    await chrome.tabs.update(id, { active: true });
    await chrome.windows.update(windowId, { focused: true });
    closing = true;
    if (isPopup) window.close();
    else await closeTab(id);
  } catch {
    showMessage('That tab no longer exists. Ctrl-L to reload', 'error');
  }
}

/** The shortcut was pressed in another window while this popup is open. */
function retarget(target: number) {
  if (target === windowId) return;
  if (anyModified()) {
    showMessage('Unsaved changes for the previous window: :w to apply or :q! to discard, then try again', 'error');
    return;
  }
  if (popupWindowId !== undefined) {
    void chrome.storage.session.set({ [POPUP_KEY]: { windowId: popupWindowId, target } satisfies PopupInfo });
  }
  closing = true;
  location.replace(`?window=${target}`);
}

function showHelp() {
  let previous = '';
  void modal(
    helpEl,
    (key) => {
      const closes = helpCloses(key, previous);
      previous = key;
      return closes || undefined;
    },
    () => true,
  );
}

const VIEW_MESSAGES: Record<View, string> = {
  both: 'Titles and URLs. Edit a URL and :w to load it',
  titles: 'Titles only (gd shows URLs)',
  urls: 'URLs only: commands and search see only URLs. Titles are shown for reference (gD shows them as text)',
};

/** Switch views as one undoable edit; a field that was edited stays on its line. */
function setView(next: View) {
  const from = bufferView();
  chosenView = next;
  rendered = render(base, viewOptions(next));
  if (next !== from) rewrite((lines) => ({ lines: switchView(lines, rendered, from, next), message: '' }));
  view.dispatch({ effects: setContext.of(context()) });
  updateBar();
  showMessage(VIEW_MESSAGES[next]);
  const key = isPopup ? 'popup' : 'tab';
  const o = viewOptions(next);
  void saveSettings({
    showUrls: { ...settings.showUrls, [key]: o.urls },
    showTitles: { ...settings.showTitles, [key]: o.titles },
  });
}

/** Turn URLs or titles on or off; turning off the only field shown turns the other on. */
function setField(field: 'urls' | 'titles', on: boolean) {
  const o = viewOptions(bufferView());
  const next = { urls: o.urls, titles: o.titles ?? true, [field]: on };
  if (!next.urls && !next.titles) next[field === 'urls' ? 'titles' : 'urls'] = true;
  setView(viewOf(next));
}

function toggleField(field: 'urls' | 'titles') {
  setField(field, !viewOptions(bufferView())[field]);
}

const lookup: Lookup = (id) => {
  const tab = base.tabs.find((t) => t.id === id);
  return tab && { url: tab.url, pinned: tab.pinned, active: fromTabId !== undefined ? id === fromTabId : tab.active };
};

/** The line range of an Ex command, 0-based; the whole buffer when none was given. */
function range(p: { line?: number; lineEnd?: number }): [number, number | undefined] {
  if (p.line === undefined) return [0, undefined];
  return [p.line, p.lineEnd ?? p.line];
}

/** Replace the buffer with a rewritten version as one undoable edit, keeping the cursor on its line. */
function rewrite(fn: (lines: string[]) => { lines: string[]; message: string }) {
  const before = view.state.doc.toString();
  const { lines, message } = fn(before.split('\n'));
  const text = lines.join('\n');
  if (text !== before) {
    const at = cursorRef();
    const id = /^\s*(\/[gb]?\d+ )/.exec(view.state.doc.lineAt(view.state.selection.main.head).text)?.[1];
    view.dispatch(rewriteSpec(before, text));
    const index = id ? lines.findIndex((l) => l.trimStart().startsWith(id)) : -1;
    view.dispatch({ selection: EditorSelection.cursor(cursorAt(view.state.doc, index === -1 ? Math.min(at.line, lines.length - 1) : index, at.col)) });
  }
  if (message) showMessage(message);
}

function defineVimCommands() {
  const bang = (p: { input: string; argString?: string }) => p.input.includes('!') || !!p.argString?.includes('!');
  const writeActive = (force: boolean) => (active === 'bookmarks' ? bookmarks.write(force) : write(force));
  const tabsOnly = (what: string) => {
    if (active === 'tabs') return false;
    showMessage(`${what} works in the tab buffer. Ctrl-^ goes there`, 'error');
    return true;
  };
  const bookmarksOnly = (what: string) => {
    if (active === 'bookmarks') return false;
    showMessage(`${what} works in the bookmark buffer: :e bookmarks`, 'error');
    return true;
  };
  Vim.defineEx('write', 'w', (_cm, p) => void writeActive(bang(p)));
  Vim.defineEx('wq', 'wq', (_cm, p) => void writeActive(bang(p)).then((ok) => ok && close()));
  Vim.defineEx('xit', 'x', (_cm, p) => void writeActive(bang(p)).then((ok) => ok && close()));
  Vim.defineEx('wall', 'wa', (_cm, p) => void writeAll(bang(p)));
  Vim.defineEx('quit', 'q', (_cm, p) => close(bang(p)));
  Vim.defineEx('edit', 'e', (_cm, p) => {
    const arg = (p.argString ?? '').replace('!', '').trim();
    if (arg === '#') return alternate();
    if (/^tabs?$/i.test(arg)) return void switchTo('tabs');
    const m = /^(?:bookmarks?|bm)(?:\/(.*))?$/i.exec(arg);
    if (m) return void switchTo('bookmarks', m[1] ?? (active === 'bookmarks' ? '' : undefined), bang(p));
    if (arg) return showMessage(`E32: :e takes tabs, bookmarks, bookmarks/folder or #, not "${arg}"`, 'error');
    if (active === 'bookmarks') {
      if (bookmarks.isModified() && !bang(p)) return showMessage('E37: No write since last change (add ! to override)', 'error');
      return void bookmarks.reload(true).then(() => showMessage('Reloaded'));
    }
    if (isModified() && !bang(p)) {
      showMessage('E37: No write since last change (add ! to override)', 'error');
    } else void reload({ fresh: true }).then(() => showMessage('Reloaded'));
  });
  Vim.defineEx('bm', 'bm', (_cm, p) => void switchTo('bookmarks', (p.argString ?? '').trim() || undefined));
  Vim.defineEx('undowrite', 'undow', () => !bookmarksOnly(':undowrite') && void bookmarks.undoWrite());
  Vim.defineEx('export', 'exp', () => !bookmarksOnly(':export') && bookmarks.exportFile());
  Vim.defineEx('sort', 'sor', (_cm, p) => {
    const args = (p.argString ?? '').replace('!', ' ').trim().toLowerCase();
    const key: SortKey | undefined = args === '' ? 'title' : (['title', 'url', 'domain'] as const).find((k) => k === args);
    if (!key) return showMessage('Usage: :sort[!] [title|url|domain]', 'error');
    const [from, to] = range(p);
    if (active === 'bookmarks') return bookmarks.sort(from, to, key, bang(p));
    rewrite((lines) => {
      const out = sortLines(lines, from, to ?? lines.length - 1, { key, reverse: bang(p) }, lookup);
      const how = `by ${key}${bang(p) ? ', reversed' : ''}`;
      return { lines: out, message: out.some((l, i) => l !== lines[i]) ? `Sorted ${how}. :w to apply` : `Already sorted ${how}` };
    });
  });
  Vim.defineEx('groupby', 'groupb', (_cm, p) => {
    if (tabsOnly(':groupby')) return;
    const what = (p.argString ?? '').trim().toLowerCase() || 'domain';
    if (what !== 'domain') return showMessage('Usage: :groupby domain', 'error');
    rewrite((lines) => {
      const r = groupByDomain(lines, lookup);
      return {
        lines: r.lines,
        message: r.groups ? `${r.groups} domain group${r.groups === 1 ? '' : 's'}. :w to apply` : 'No domain has more than one ungrouped tab',
      };
    });
  });
  Vim.defineEx('dedup', 'ded', (_cm, p) => {
    const [from, to] = range(p);
    if (active === 'bookmarks') return bookmarks.dedup(from, to);
    rewrite((lines) => {
      const r = dedupLines(lines, from, to ?? lines.length - 1, lookup);
      return {
        lines: r.lines,
        message: r.removed ? `Removed ${r.removed} duplicate${r.removed === 1 ? '' : 's'}. :w to close them` : 'No duplicates',
      };
    });
  });
  Vim.defineEx('cleanurls', 'cleanu', (_cm, p) => {
    const [from, to] = range(p);
    if (active === 'bookmarks') return bookmarks.cleanUrls(from, to);
    const v = bufferView();
    rewrite((lines) => {
      const r = cleanUrls(lines, from, to ?? lines.length - 1, lookup, v);
      return {
        lines: r.lines,
        message: r.changed ? `Removed tracking parameters from ${plural(r.changed, 'URL')}. :w to load them` : 'No tracking parameters',
      };
    });
  });
  const moveOrCopy = (copy: boolean) => (cm: { getCursor(): { line: number } }, p: { line?: number; lineEnd?: number; argString?: string }) => {
    const count = view.state.doc.lines;
    const from = p.line ?? cm.getCursor().line;
    const to = p.lineEnd ?? from;
    const address = parseAddress(p.argString ?? '', cm.getCursor().line, count);
    if (address === undefined) return showMessage(`E14: Invalid address. Usage: :${copy ? 't' : 'm'} 0 | N | . | $ | +N | -N`, 'error');
    rewrite((lines) => {
      const out = moveLines(lines, from, to, address, copy);
      if (typeof out === 'string') {
        showMessage(out, 'error');
        return { lines, message: '' };
      }
      const n = to - from + 1;
      const what = active === 'tabs' ? 'duplicate the tabs' : 'create the copies';
      return { lines: out, message: copy ? `${plural(n, 'line')} copied. :w to ${what}` : `${plural(n, 'line')} moved` };
    });
  };
  Vim.defineEx('move', 'm', moveOrCopy(false));
  Vim.defineEx('copy', 'co', moveOrCopy(true));
  Vim.defineEx('t', 't', moveOrCopy(true));
  Vim.defineEx('help', 'h', () => showHelp());
  for (const field of ['urls', 'titles'] as const) {
    Vim.defineOption(field, undefined, 'boolean', [], (value?: boolean, cm?: unknown) => {
      if (value === undefined) return viewOptions(active === 'bookmarks' ? bookmarks.bufferView() : bufferView())[field] !== false;
      if (cm && active === 'bookmarks') bookmarks.setField(field, value);
      else if (cm) setField(field, value);
      return undefined;
    });
  }
  Vim.defineOption('number', undefined, 'boolean', ['nu'], (value?: boolean, cm?: unknown) => {
    if (value === undefined) return numbers === 'absolute';
    if (cm) setNumbers(value ? 'absolute' : numbers === 'absolute' ? 'off' : numbers);
    return undefined;
  });
  Vim.defineOption('relativenumber', undefined, 'boolean', ['rnu'], (value?: boolean, cm?: unknown) => {
    if (value === undefined) return numbers === 'relative';
    if (cm) setNumbers(value ? 'relative' : numbers === 'relative' ? 'off' : numbers);
    return undefined;
  });
  Vim.defineEx('options', 'opt', () => void chrome.runtime.openOptionsPage());
  Vim.defineEx('colorscheme', 'colo', (_cm, p) => {
    const name = (p.argString ?? '').trim().toLowerCase();
    const names = [SYSTEM_THEME.id, ...THEMES.map((t) => t.id)];
    if (!name) {
      void loadSettings().then((s) => showMessage(`${s.theme}. Available: ${names.join(', ')}`));
      return;
    }
    if (name !== SYSTEM_THEME.id && !themeById(name)) {
      showMessage(`E185: Cannot find color scheme '${name}'. Available: ${names.join(', ')}`, 'error');
      return;
    }
    void saveSettings({ theme: name });
  });
  const toggle = (field: 'urls' | 'titles') => {
    if (active === 'tabs') return toggleField(field);
    bookmarks.setField(field, !viewOptions(bookmarks.bufferView())[field]);
    updateBar();
  };
  Vim.defineAction('tbGoToTab', () => (active === 'tabs' ? void goToTab() : bookmarks.enter(() => foldCommands.za(view))));
  Vim.defineAction('tbClose', () => close());
  Vim.defineAction('tbHelp', () => showHelp());
  Vim.defineAction('tbToggleUrls', () => toggle('urls'));
  Vim.defineAction('tbToggleTitles', () => toggle('titles'));
  Vim.defineAction('tbAlternate', () => alternate());
  Vim.defineAction('tbReload', () => {
    const modified = active === 'tabs' ? isModified() : bookmarks.isModified();
    if (modified) showMessage('Unsaved changes. Use :e! to discard them and reload', 'error');
    else void (active === 'tabs' ? reload() : bookmarks.reload()).then(() => showMessage('Reloaded'));
  });
  for (const [keys, run] of Object.entries(foldCommands)) {
    Vim.defineAction(`tbFold${keys}`, () => void run(view));
    Vim.mapCommand(keys, 'action', `tbFold${keys}`, {}, { context: 'normal' });
  }
  Vim.mapCommand('<C-^>', 'action', 'tbAlternate', {}, { context: 'normal' });
  Vim.mapCommand('<C-6>', 'action', 'tbAlternate', {}, { context: 'normal' });
  Vim.mapCommand('<CR>', 'action', 'tbGoToTab', {}, { context: 'normal' });
  Vim.mapCommand('q', 'action', 'tbClose', {}, { context: 'normal' });
  Vim.mapCommand('g?', 'action', 'tbHelp', {}, { context: 'normal' });
  Vim.mapCommand('gd', 'action', 'tbToggleUrls', {}, { context: 'normal' });
  Vim.mapCommand('gD', 'action', 'tbToggleTitles', {}, { context: 'normal' });
  Vim.mapCommand('<C-l>', 'action', 'tbReload', {}, { context: 'normal' });
}

/**
 * Tab, Shift-Tab, Ctrl-N and Ctrl-P complete commands and arguments on the `:` line, with the
 * matches in a list above it. Esc closes the list and restores what was typed.
 */
function setupCompletion() {
  const list = document.createElement('div');
  list.className = 'tb-complete';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Completions');
  list.hidden = true;
  document.body.append(list);
  const themes = [SYSTEM_THEME.id, ...THEMES.map((t) => t.id)];
  let state: { input: HTMLInputElement; typed: string; head: string; items: Item[]; index: number } | undefined;

  const hide = () => {
    state = undefined;
    list.hidden = true;
  };
  const draw = () => {
    if (!state) return hide();
    list.replaceChildren(
      ...state.items.map((item, i) => {
        const row = document.createElement('div');
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(i === state!.index));
        const name = document.createElement('span');
        name.className = 'tb-complete-name';
        name.textContent = item.value;
        const desc = document.createElement('span');
        desc.className = 'tb-complete-desc';
        desc.textContent = item.description;
        row.append(name, desc);
        return row;
      }),
    );
    const panel = state.input.closest('.cm-panels') ?? state.input;
    const rect = state.input.getBoundingClientRect();
    list.style.left = `${Math.max(rect.left - 12, 4)}px`;
    list.style.bottom = `${window.innerHeight - panel.getBoundingClientRect().top + 4}px`;
    list.hidden = false;
    list.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  };

  window.addEventListener(
    'keydown',
    (e) => {
      const input = e.target as HTMLInputElement;
      if (input.tagName !== 'INPUT' || !input.closest('.cm-vim-panel')) return;
      // The prompt is a span holding the prefix as text, then the input: `:` for commands, `/` for search.
      if (input.parentElement?.textContent?.trim() !== ':') return;
      const ctrl = e.ctrlKey && !e.metaKey && !e.altKey;
      const step = e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey ? (e.shiftKey ? -1 : 1) : ctrl && e.key === 'n' ? 1 : ctrl && e.key === 'p' ? -1 : 0;
      if (step !== 0) {
        e.preventDefault();
        e.stopPropagation();
        if (!state || state.input !== input) {
          const r = complete(input.value, themes, bookmarks.tree ? folderPaths(bookmarks.tree) : []);
          // Keep the folder list current for the next Tab while the bookmark buffer is not open.
          if (!bookmarks.loaded) void bookmarks.peek();
          if (r.items.length === 0) return hide();
          if (r.items.length === 1) {
            input.value = r.head + r.items[0]!.value;
            return hide();
          }
          state = { input, typed: input.value, ...r, index: -1 };
          input.addEventListener('blur', hide, { once: true });
        }
        state.index = cycle(state.index, state.items.length, step);
        input.value = state.index === -1 ? state.typed : state.head + state.items[state.index]!.value;
        draw();
        return;
      }
      if (e.key === 'Escape' && state) {
        e.preventDefault();
        e.stopPropagation();
        input.value = state.typed;
        return hide();
      }
      if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) hide();
    },
    true,
  );
}

function watchWindow() {
  let timer: number | undefined;
  const changed = (wid?: number) => {
    if (busy || (wid !== undefined && wid !== windowId)) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (busy) return;
      const mode = getCM(view)?.state.vim;
      const inNormalMode = mode && !mode.insertMode && !mode.visualMode;
      if (!isModified() && inNormalMode) void reload();
      else {
        stale = true;
        updateBar();
      }
    }, 150);
  };
  chrome.tabs.onCreated.addListener((t) => changed(t.windowId));
  chrome.tabs.onRemoved.addListener((_id, info) => changed(info.windowId));
  chrome.tabs.onMoved.addListener((_id, info) => changed(info.windowId));
  chrome.tabs.onAttached.addListener(() => changed());
  chrome.tabs.onDetached.addListener(() => changed());
  chrome.tabs.onUpdated.addListener((_id, info, tab) => {
    if ('title' in info || 'url' in info || 'pinned' in info || 'groupId' in info || 'favIconUrl' in info) changed(tab.windowId);
  });
  chrome.tabGroups.onCreated.addListener((g) => changed(g.windowId));
  chrome.tabGroups.onUpdated.addListener((g) => changed(g.windowId));
  chrome.tabGroups.onRemoved.addListener((g) => changed(g.windowId));
  chrome.windows.onRemoved.addListener((id) => {
    if (id === windowId && isPopup) window.close();
  });
}

async function main() {
  settings = await loadSettings();
  applyLook(settings);
  const key = isPopup ? 'popup' : 'tab';
  chosenView = viewOf({ urls: settings.showUrls[key], titles: settings.showTitles[key] });
  onSettingsChanged((next) => {
    settings = next;
    applyLook(next);
    if (view && active === 'tabs') view.dispatch({ effects: setContext.of(context()) });
    else if (view) bookmarks.refreshContext();
  });
  bookmarks = new BookmarkBuffer(
    {
      view: () => view,
      active: () => active === 'bookmarks',
      swapState,
      makeState: (text, own) =>
        makeState(text, 0, [
          EditorView.contentAttributes.of({ 'aria-label': 'Bookmarks buffer' }),
          placeholder('No bookmarks. Type a URL on an indented line and :w to add one'),
          own,
        ]),
      showMessage,
      confirm: confirmSections,
      rewrite,
      updateBar,
      jumpToLine,
      titleWidth,
      tabs: (id) => {
        const t = base.tabs.find((tab) => tab.id === id);
        return t && { title: t.title, url: t.url };
      },
      initialView: () => settings.bookmarkView,
      saveView: (v) => void saveSettings({ bookmarkView: v }),
      openUrl: (url) => void openBookmark(url),
    },
    refused,
  );
  const self = await chrome.tabs.getCurrent();
  windowId = Number(params.get('window')) || self?.windowId || (await chrome.windows.getCurrent()).id!;
  selfTabId = self?.windowId === windowId ? self.id : undefined;
  popupWindowId = self?.windowId;
  defineVimCommands();
  setupCompletion();
  void bookmarks.peek();
  await reload();
  view.focus();
  watchWindow();
  if (!settings.seenHelp) {
    showHelp();
    void saveSettings({ seenHelp: true });
  }

  chrome.runtime.onMessage.addListener((msg: PopupMessage) => {
    if (msg.type === 'toggle') close();
    if (msg.type === 'retarget' && isPopup) retarget(msg.target);
    if (msg.type === 'from') fromTabId = msg.tabId;
  });
  if (isPopup) {
    window.addEventListener('blur', () => {
      setTimeout(() => {
        if (!document.hasFocus() && !anyModified() && confirmEl.hidden) window.close();
      }, 100);
    });
  }
  window.addEventListener('beforeunload', (e) => {
    if (anyModified() && !closing) e.preventDefault();
  });
  window.addEventListener('focus', () => view.focus());

  // The Vim prompt returns focus to the buffer before running the command. If the command
  // throws (an invalid pattern in :s), Enter's default action would then split a line.
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Enter' && (e.target as HTMLElement).closest?.('.cm-vim-panel')) e.preventDefault();
    },
    true,
  );
  window.addEventListener('error', (e) => showMessage(uncaughtMessage(e.message), 'error'));
}

void main().catch((e) => showMessage(`Could not load the window: ${e instanceof Error ? e.message : e}`, 'error'));

