import { history, historyKeymap, defaultKeymap } from '@codemirror/commands';
import { EditorSelection, EditorState } from '@codemirror/state';
import { indentUnit } from '@codemirror/language';
import { EditorView, drawSelection, highlightActiveLine, keymap } from '@codemirror/view';
import { Vim, getCM, vim } from '@replit/codemirror-vim';
import { planBuffer, rearrangedSince, type Change, type Plan } from '../../src/core/plan';
import { render, type LineRef, type Rendered } from '../../src/core/render';
import type { LineError, WindowState } from '../../src/core/types';
import { applyPlan } from '../../src/browser/apply';
import { POPUP_KEY, type PopupInfo, type PopupMessage } from '../../src/browser/popup';
import { readWindow } from '../../src/browser/state';
import { dedupLines, groupByDomain, sortLines, type Lookup, type SortKey } from '../../src/core/transforms';
import { applyLook, loadSettings, onSettingsChanged } from '../../src/settings';
import { bufferExtensions, setContext, type DecorationContext } from './decorations';

const params = new URLSearchParams(location.search);
const isPopup = params.has('window');

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const messageEl = $('message');
const summaryEl = $('summary');
const flagsEl = $('flags');
const confirmEl = $('confirm');
const confirmBody = $('confirm-body');
const helpEl = $('help');

let windowId: number;
let selfTabId: number | undefined;
/** The state the buffer was last rendered from. */
let base: WindowState;
let rendered: Rendered;
let view: EditorView;
let busy = false;
let stale = false;
let closing = false;
let popupWindowId: number | undefined;
/** Tab mode: the tab to return to when the editor closes. */
let fromTabId = Number(params.get('from')) || undefined;

function isModified(): boolean {
  return view.state.doc.toString() !== rendered.text;
}

function showMessage(text: string, kind: 'info' | 'error' = 'info') {
  messageEl.textContent = text;
  messageEl.classList.toggle('error', kind === 'error');
}

function updateBar() {
  const groups = new Set(base.tabs.map((t) => t.groupId).filter((g) => g !== -1)).size;
  summaryEl.textContent = `${base.tabs.length} tab${base.tabs.length === 1 ? '' : 's'}, ${groups} group${groups === 1 ? '' : 's'}`;
  flagsEl.replaceChildren();
  const add = (text: string, cls = '') => {
    const s = document.createElement('span');
    s.className = `flag ${cls}`;
    s.textContent = text;
    flagsEl.append(s);
  };
  if (isModified()) add('[+] modified');
  if (stale) add('window changed, Ctrl-L to reload', 'warn');
}

function context(errors: LineError[] = []): DecorationContext {
  return {
    tabs: new Map(base.tabs.map((t) => [t.id, t])),
    groups: new Map(base.groups.map((g) => [g.id, g])),
    selfTabId,
    errors,
  };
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
  const m = /^\s*\/(g?)(\d+) /.exec(line.text);
  const ref: LineRef | undefined = m ? { kind: m[1] ? 'group' : 'tab', id: Number(m[2]) } : undefined;
  const col = state.selection.main.head - line.from - (m ? m[0].length : 0);
  return { ref, line: line.number - 1, col: Math.max(col, 0) };
}

function lineOf(r: Rendered, at: CursorRef): number {
  const i = at.ref ? r.lines.findIndex((l) => l.kind === at.ref!.kind && l.id === at.ref!.id) : -1;
  return i !== -1 ? i : Math.min(at.line, Math.max(r.lines.length - 1, 0));
}

function cursorAt(doc: EditorState['doc'], lineIndex: number, col = 0): number {
  const line = doc.line(Math.min(lineIndex + 1, doc.lines));
  const m = /^\s*\/g?\d+ /.exec(line.text);
  const start = line.from + (m ? m[0].length : 0);
  return Math.min(start + col, Math.max(line.to - 1, start));
}

function createState(text: string, cursor: number): EditorState {
  return EditorState.create({
    doc: text,
    selection: EditorSelection.cursor(cursor),
    extensions: [
      vim({ status: true }),
      history(),
      indentUnit.of('    '),
      EditorState.tabSize.of(4),
      drawSelection(),
      highlightActiveLine(),
      keymap.of([...defaultKeymap, ...historyKeymap]),
      EditorView.contentAttributes.of({ 'aria-label': 'Tabs buffer', spellcheck: 'false', autocapitalize: 'off' }),
      bufferExtensions(),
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
  base = next;
  rendered = render(base);
  stale = false;
  const line = lineOf(rendered, at);

  if (!view) view = new EditorView({ parent: $('editor'), state: createState(rendered.text, 0) });
  else if (fresh || view.state.doc.toString() !== rendered.text) view.setState(createState(rendered.text, 0));
  view.dispatch({
    effects: setContext.of(context()),
    selection: EditorSelection.cursor(cursorAt(view.state.doc, line, at.ref && keepTab === undefined ? at.col : 0)),
    scrollIntoView: true,
  });
  updateBar();
}

function changeSections(p: Plan): [string, string[], string?][] {
  const by = <K extends Change['kind']>(kind: K) => p.changes.filter((c): c is Extract<Change, { kind: K }> => c.kind === kind);
  const sections: [string, string[], string?][] = [
    ['Close', by('close').map((c) => c.title)],
    ['Open', by('open').map((c) => c.url)],
    ['Duplicate', by('duplicate').map((c) => c.title)],
    ['Move', by('move').map((c) => c.title)],
    ['Change group', by('regroup').map((c) => `${c.title}: ${c.from ?? 'no group'} → ${c.to ?? 'no group'}`)],
    [
      'Groups',
      [
        ...by('create-group').map((c) => `New: ${c.name}${c.color ? ` (${c.color})` : ''}, ${c.size} tab${c.size === 1 ? '' : 's'}`),
        ...by('rename-group').map((c) => `Rename: ${c.from} → ${c.to}`),
        ...by('recolor-group').map((c) => `Colour: ${c.name}, ${c.from} → ${c.to}`),
        ...by('collapse-group').map((c) => `${c.collapsed ? 'Collapse' : 'Expand'}: ${c.name}`),
        ...by('remove-group').map((c) => `Remove: ${c.name}`),
      ],
    ],
    ['Skipped', p.warnings.map((w) => w.message), 'warn'],
  ];
  if (p.entries.length === 0) sections.unshift(['Warning', ['Every tab is closed, so the window closes too'], 'warn']);
  return sections.filter(([, items]) => items.length > 0);
}

function confirm(p: Plan): Promise<boolean> {
  confirmBody.replaceChildren();
  for (const [title, items, cls] of changeSections(p)) {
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
  return modal(confirmEl, (key) => {
    if (key === 'y' || key === 'Enter') return true;
    if (key === 'n' || key === 'Escape' || key === 'q') return false;
    return undefined;
  });
}

function modal<T>(el: HTMLElement, onKey: (key: string) => T | undefined): Promise<T> {
  el.hidden = false;
  const dialog = el.querySelector<HTMLElement>('.dialog')!;
  dialog.focus();
  return new Promise((resolve) => {
    const handler = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
      const result = onKey(e.key);
      if (result === undefined) return;
      window.removeEventListener('keydown', handler, true);
      el.hidden = true;
      view.focus();
      resolve(result);
    };
    window.addEventListener('keydown', handler, true);
  });
}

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
    const result = planBuffer(base, rendered.titles, view.state.doc.toString(), current);
    if (!result.ok) {
      const { errors } = result;
      view.dispatch({ effects: setContext.of(context(errors)) });
      const first = errors[0]!;
      showMessage(`${errors.length} error${errors.length === 1 ? '' : 's'}. Line ${first.line + 1}: ${first.message}`, 'error');
      return false;
    }
    const p = result.plan;
    if (p.changes.length === 0 && p.warnings.length === 0) {
      showMessage('No changes');
      return true;
    }
    if (!force && rearrangedSince(base, current)) {
      showMessage(
        'W11: The window was rearranged since the buffer was loaded. :e! reloads (drops your edits), :w! applies anyway',
        'error',
      );
      return false;
    }
    if (!(await confirm(p))) {
      showMessage('Cancelled');
      return false;
    }
    const keepTab = cursorTabId();
    const { failures } = await applyPlan(p, base, windowId, selfTabId);
    if (p.entries.length === 0) return true; // Every tab was closed, and with them the window.
    await reload({ fresh: true, keepTab });
    if (failures.length > 0) showMessage(`${failures.length} action(s) failed: ${failures.join('; ')}`, 'error');
    else showMessage(`Applied ${p.changes.length} change${p.changes.length === 1 ? '' : 's'}`);
    return failures.length === 0;
  } finally {
    busy = false;
  }
}

function close(force = false): void {
  if (!force && isModified()) {
    showMessage('E37: No write since last change (add ! to override)', 'error');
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
  if (isModified()) {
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
  void modal(helpEl, () => true);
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
    view.dispatch({ changes: { from: 0, to: before.length, insert: text } });
    const index = at.ref ? lines.findIndex((l) => new RegExp(`^\\s*\\/${at.ref!.kind === 'group' ? 'g' : ''}${at.ref!.id} `).test(l)) : -1;
    view.dispatch({ selection: EditorSelection.cursor(cursorAt(view.state.doc, index === -1 ? Math.min(at.line, lines.length - 1) : index, at.col)) });
  }
  if (message) showMessage(message);
}

function defineVimCommands() {
  const bang = (p: { input: string; argString?: string }) => p.input.includes('!') || !!p.argString?.includes('!');
  Vim.defineEx('write', 'w', (_cm, p) => void write(bang(p)));
  Vim.defineEx('wq', 'wq', (_cm, p) => void write(bang(p)).then((ok) => ok && close(true)));
  Vim.defineEx('xit', 'x', (_cm, p) => void write(bang(p)).then((ok) => ok && close(true)));
  Vim.defineEx('quit', 'q', (_cm, p) => close(bang(p)));
  Vim.defineEx('edit', 'e', (_cm, p) => {
    if (isModified() && !bang(p)) {
      showMessage('E37: No write since last change (add ! to override)', 'error');
    } else void reload({ fresh: true }).then(() => showMessage('Reloaded'));
  });
  Vim.defineEx('sort', 'sor', (_cm, p) => {
    const args = (p.argString ?? '').replace('!', ' ').trim().toLowerCase();
    const key: SortKey | undefined = args === '' ? 'title' : (['title', 'url', 'domain'] as const).find((k) => k === args);
    if (!key) return showMessage('Usage: :sort[!] [title|url|domain]', 'error');
    const [from, to] = range(p);
    rewrite((lines) => ({ lines: sortLines(lines, from, to ?? lines.length - 1, { key, reverse: bang(p) }, lookup), message: '' }));
  });
  Vim.defineEx('groupby', 'groupb', (_cm, p) => {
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
    rewrite((lines) => {
      const r = dedupLines(lines, from, to ?? lines.length - 1, lookup);
      return {
        lines: r.lines,
        message: r.removed ? `Removed ${r.removed} duplicate${r.removed === 1 ? '' : 's'}. :w to close them` : 'No duplicates',
      };
    });
  });
  Vim.defineEx('options', 'opt', () => void chrome.runtime.openOptionsPage());
  Vim.defineAction('tbGoToTab', () => void goToTab());
  Vim.defineAction('tbClose', () => close());
  Vim.defineAction('tbHelp', () => showHelp());
  Vim.defineAction('tbReload', () => {
    if (isModified()) showMessage('Unsaved changes. Use :e! to discard them and reload', 'error');
    else void reload().then(() => showMessage('Reloaded'));
  });
  Vim.mapCommand('<CR>', 'action', 'tbGoToTab', {}, { context: 'normal' });
  Vim.mapCommand('q', 'action', 'tbClose', {}, { context: 'normal' });
  Vim.mapCommand('g?', 'action', 'tbHelp', {}, { context: 'normal' });
  Vim.mapCommand('<C-l>', 'action', 'tbReload', {}, { context: 'normal' });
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
  applyLook(await loadSettings());
  onSettingsChanged((settings) => applyLook(settings));
  const self = await chrome.tabs.getCurrent();
  windowId = Number(params.get('window')) || self?.windowId || (await chrome.windows.getCurrent()).id!;
  selfTabId = self?.windowId === windowId ? self.id : undefined;
  popupWindowId = self?.windowId;
  defineVimCommands();
  await reload();
  view.focus();
  watchWindow();

  chrome.runtime.onMessage.addListener((msg: PopupMessage) => {
    if (msg.type === 'toggle') close();
    if (msg.type === 'retarget' && isPopup) retarget(msg.target);
    if (msg.type === 'from') fromTabId = msg.tabId;
  });
  if (isPopup) {
    window.addEventListener('blur', () => {
      setTimeout(() => {
        if (!document.hasFocus() && !isModified() && confirmEl.hidden) window.close();
      }, 100);
    });
  }
  window.addEventListener('beforeunload', (e) => {
    if (isModified() && !closing) e.preventDefault();
  });
  window.addEventListener('focus', () => view.focus());
}

void main().catch((e) => showMessage(`Could not load the window: ${e instanceof Error ? e.message : e}`, 'error'));

