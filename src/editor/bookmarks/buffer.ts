import type { EditorState, Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { hasBookmarks, requestBookmarks } from '../../browser/platform';
import { applyBookmarkPlan, readBookmarks, storageJournal, watchBookmarks, type BookmarksApi } from '../../browser/bookmarks';
import { exportHtml } from '../../core/bookmarks/export';
import { restoreEntry } from '../../core/bookmarks/journal';
import { isNewFolder, parseBookmarkLine } from '../../core/bookmarks/parse';
import { planBookmarks, type BookmarkPlan, type BookmarkSection } from '../../core/bookmarks/plan';
import { renderBookmarks } from '../../core/bookmarks/render';
import { BOOKMARK_LINES, bookmarkIdOf } from '../../core/ids';
import { cleanBookmarkUrls, dedupBookmarkLines, sortBookmarkLines, type BookmarkSortKey } from '../../core/bookmarks/transforms';
import { findFolder, findNode } from '../../core/bookmarks/tree';
import type { BookmarkNode, RenderedBookmarks, TabLookup } from '../../core/bookmarks/types';
import { normalizeUrl } from '../../core/parse';
import { URL_SEP, viewOf, viewOptions, type View } from '../../core/render';
import { cleanUrl, detectView, duplicateKey, switchView } from '../../core/transforms';
import type { LineError } from '../../core/types';
import { bookmarkContext, bookmarkExtensions, setBookmarkContext, type BookmarkContext } from './decorations';
import { foldLines, foldedLines } from '../folding';
import { plural, type Section } from '../ui';

/** What the editor page provides to the bookmark buffer. */
export interface BookmarkEnv {
  view(): EditorView;
  /** Whether the bookmark buffer is on screen. */
  active(): boolean;
  makeState(text: string, extensions: Extension): EditorState;
  /** Put a new state on screen with Vim wired to it; returns the previous state. */
  swapState(state: EditorState): EditorState;
  showMessage(text: string, kind?: 'info' | 'error'): void;
  confirm(title: string, sections: Section[]): Promise<boolean>;
  /** Say that some actions of a write failed, then `note`; more than one are listed in a dialog. */
  reportFailures(failures: string[], note?: string): void;
  rewrite(fn: (lines: string[]) => { lines: string[]; message: string }): void;
  updateBar(): void;
  jumpToLine(line: number): void;
  titleWidth(): number;
  tabs: TabLookup;
  /** The view to start in. */
  initialView(): View;
  saveView(view: View): void;
  /** Open a URL from a bookmark line, as Enter does. */
  openUrl(url: string): void;
  /** Whether Vim is at rest in normal mode, with no prompt open and no keys pending. */
  vimIdle(): boolean;
  /** Run `fn` once, the next time Vim is idle. */
  whenVimIdle(fn: () => void): void;
}

const api = () => chrome.bookmarks as unknown as BookmarksApi;
const SECTIONS: BookmarkSection[] = ['Create', 'Move', 'Rename', 'Change URL', 'Delete'];
/** Fold folders below the top level when the buffer first opens. */
const isDeepFolder = (line: string) => /^ {4,}/.test(line) && line.endsWith('/') && bookmarkIdOf(line) !== undefined;

export class BookmarkBuffer {
  tree?: BookmarkNode;
  base?: RenderedBookmarks;
  /** The buffer as rendered in each view; any of them counts as unmodified. */
  private texts: string[] = [];
  rootId?: string;
  private chosenView: View = 'both';
  stale = false;
  busy = false;
  private importing = false;
  private listening = false;
  /** The bookmarks permission is held, as last checked. */
  private granted = false;
  /** The journal entry put back with :undowrite, dropped once written. */
  private restoring?: number;
  /** The buffer's state while the tab buffer is on screen. */
  parked?: EditorState;

  constructor(
    private env: BookmarkEnv,
    private onRefused: (dropped: number, kept: number) => void,
  ) {}

  get loaded(): boolean {
    return this.base !== undefined;
  }

  name(): string {
    const root = this.rootId !== undefined ? this.base?.nodes.get(this.rootId) : undefined;
    return root ? `bookmarks/${root.title}` : 'bookmarks';
  }

  private state(): EditorState | undefined {
    return this.env.active() ? this.env.view().state : this.parked;
  }

  isModified(): boolean {
    const s = this.state();
    return s !== undefined && !this.texts.includes(s.doc.toString());
  }

  bufferView(): View {
    const s = this.state();
    if (!s || !this.base) return this.chosenView;
    return detectView(s.doc.toString().split('\n'), this.base, this.chosenView, BOOKMARK_LINES);
  }

  context(errors: LineError[] = []): BookmarkContext {
    return { base: this.base, view: this.bufferView(), errors, titleWidth: this.env.titleWidth(), tabs: this.env.tabs };
  }

  /**
   * Read the tree for `:e bookmarks/` completion before the buffer is opened, if the
   * permission is already held. Never asks for it.
   */
  async peek(): Promise<void> {
    this.granted = await hasBookmarks();
    if (this.loaded || !this.granted) return;
    this.tree = await readBookmarks(api());
  }

  /**
   * Ask for the bookmarks permission unless an earlier check found it held. Call it before
   * any `await` in a key handler, or Firefox will not show the prompt.
   */
  permit(): Promise<boolean> {
    if (this.granted) return Promise.resolve(true);
    return requestBookmarks().then((ok) => (this.granted = ok));
  }

  /**
   * Read the tree and make a state for it, rooted at the folder `path` names if given.
   * Returns an error message instead when that fails.
   */
  async open(path?: string): Promise<EditorState | string> {
    this.tree = await readBookmarks(api());
    let rootId: string | undefined;
    if (path) {
      const folder = findFolder(this.tree, path);
      if (!folder) return `E344: No folder "${path}" in bookmarks`;
      rootId = folder.id;
    }
    this.rootId = rootId;
    this.chosenView = this.env.initialView();
    this.render();
    this.listen();
    const state = this.env.makeState(this.base!.text, bookmarkExtensions(this.onRefused));
    const tr = state.update({ effects: [setBookmarkContext.of(this.context()), ...foldLines(state, isDeepFolder)] });
    return tr.state;
  }

  private render() {
    this.base = renderBookmarks(this.tree!, { view: this.chosenView, rootId: this.rootId });
    this.texts = (['both', 'titles', 'urls'] as const).map((v) => renderBookmarks(this.tree!, { view: v, rootId: this.rootId }).text);
  }

  /** Re-read the tree and show it, keeping the cursor line and folds. Needs the buffer on screen. */
  async reload(fresh = false): Promise<void> {
    const view = this.env.view();
    const before = view.state.doc;
    const tree = await readBookmarks(api());
    if (!fresh && view.state.doc !== before) {
      this.stale = true;
      this.env.updateBar();
      return;
    }
    if (!fresh && this.loaded) this.chosenView = this.bufferView();
    const head = view.state.selection.main.head;
    const cursorLine = view.state.doc.lineAt(head);
    const cursorId = bookmarkIdOf(cursorLine.text);
    const folded = foldedLines(view.state);
    const foldedIds = new Set([...folded].map(bookmarkIdOf).filter(Boolean));
    this.tree = tree;
    if (this.rootId !== undefined && !findNode(tree, this.rootId)) this.rootId = undefined;
    this.render();
    this.stale = false;
    let state = this.env.makeState(this.base!.text, bookmarkExtensions(this.onRefused));
    state = state.update({
      effects: [setBookmarkContext.of(this.context()), ...foldLines(state, (t) => foldedIds.has(bookmarkIdOf(t)))],
    }).state;
    this.env.swapState(state);
    const index = cursorId !== undefined ? this.base!.lines.indexOf(cursorId) : -1;
    this.env.jumpToLine(index !== -1 ? index : Math.min(cursorLine.number - 1, view.state.doc.lines - 1));
    view.dispatch({ effects: setBookmarkContext.of(this.context()) });
    this.env.updateBar();
  }

  /**
   * Keep the buffer in step with changes made elsewhere: re-render when clean and Vim is idle,
   * else mark it stale. A clean buffer waiting for Vim (an open `:` prompt) re-renders after.
   */
  private listen() {
    if (this.listening) return;
    this.listening = true;
    let timer: number | undefined;
    const markStale = () => {
      this.stale = true;
      this.env.updateBar();
    };
    const settle = () => {
      // A write is running; the reload after it clears the mark.
      if (this.busy || !this.env.active() || this.isModified()) return markStale();
      if (this.env.vimIdle()) return void this.reload();
      markStale();
      this.env.whenVimIdle(schedule);
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = window.setTimeout(settle, 150);
    };
    const changed = () => {
      if (this.importing) return;
      if (this.busy) return markStale();
      schedule();
    };
    watchBookmarks(changed, (importing) => {
      this.importing = importing;
      if (!importing) changed();
    });
  }

  async write(force = false): Promise<boolean> {
    if (this.busy || !this.base) return false;
    this.busy = true;
    try {
      const view = this.env.view();
      const result = planBookmarks(this.base, view.state.doc.toString(), this.bufferView(), this.env.tabs);
      if (!result.ok) {
        view.dispatch({ effects: setBookmarkContext.of(this.context(result.errors)) });
        const first = result.errors[0]!;
        this.env.jumpToLine(first.line);
        this.env.showMessage(`${plural(result.errors.length, 'error')}. Line ${first.line + 1}: ${first.message}`, 'error');
        return false;
      }
      const p = result.plan;
      if (p.changes.length === 0) {
        this.env.showMessage('No changes');
        return true;
      }
      if (this.stale && !force) {
        this.env.showMessage('W11: Bookmarks changed since the buffer was loaded. :e! reloads (drops your edits), :w! applies anyway', 'error');
        return false;
      }
      if (!(await this.env.confirm(`Apply ${plural(p.changes.length, 'change')} to bookmarks?`, bookmarkSections(p)))) {
        this.env.showMessage('Cancelled');
        return false;
      }
      const { failures, shortened } = await applyBookmarkPlan(p, this.base.nodes, api(), storageJournal);
      if (failures.length === 0 && this.restoring !== undefined) {
        const time = this.restoring;
        await storageJournal.save((await storageJournal.load()).filter((e) => e.time !== time));
      }
      this.restoring = undefined;
      await this.reload(true);
      if (failures.length > 0) this.env.reportFailures(failures, shortened ? HISTORY_DROPPED : '');
      else this.env.showMessage(appliedMessage(p, shortened));
      return failures.length === 0;
    } finally {
      this.busy = false;
    }
  }

  /** Switch views as one undoable edit; a field that was edited stays on its line. */
  setView(next: View) {
    if (!this.base) return;
    const from = this.bufferView();
    this.chosenView = next;
    if (next !== from) this.env.rewrite((lines) => ({ lines: switchView(lines, this.base!, from, next, BOOKMARK_LINES), message: '' }));
    this.env.view().dispatch({ effects: setBookmarkContext.of(this.context()) });
    this.env.saveView(next);
  }

  setField(field: 'urls' | 'titles', on: boolean) {
    const o = viewOptions(this.bufferView());
    const next = { urls: o.urls, titles: o.titles ?? true, [field]: on };
    if (!next.urls && !next.titles) next[field === 'urls' ? 'titles' : 'urls'] = true;
    this.setView(viewOf(next));
  }

  sort(from: number, to: number | undefined, key: BookmarkSortKey, reverse: boolean) {
    const view = this.bufferView();
    this.env.rewrite((lines) => {
      const out = sortBookmarkLines(lines, from, to ?? lines.length - 1, { key, reverse }, this.base!.nodes, view);
      const changed = out.some((l, i) => l !== lines[i]);
      const how = `by ${key}${reverse ? ', reversed' : ''}`;
      return { lines: out, message: changed ? `Sorted ${how} within each folder, folders first. :w to apply` : `Already sorted ${how}` };
    });
  }

  dedup(from: number, to: number | undefined) {
    const view = this.bufferView();
    this.env.rewrite((lines) => {
      const r = dedupBookmarkLines(lines, from, to ?? lines.length - 1, this.base!.nodes, view, duplicateKey);
      return { lines: r.lines, message: r.removed ? `Removed ${plural(r.removed, 'duplicate')}. :w to delete them` : 'No duplicates' };
    });
  }

  cleanUrls(from: number, to: number | undefined) {
    const view = this.bufferView();
    this.env.rewrite((lines) => {
      const r = cleanBookmarkUrls(lines, from, to ?? lines.length - 1, this.base!.nodes, view, cleanUrl);
      return { lines: r.lines, message: r.changed ? `Removed tracking parameters from ${plural(r.changed, 'URL')}. :w to save them` : 'No tracking parameters' };
    });
  }

  /** :undowrite: put the last write's deleted bookmarks back as new lines. */
  async undoWrite() {
    const entries = await storageJournal.load();
    const entry = [...entries].reverse().find((e) => e.time !== this.restoring && e.removed.length > 0);
    if (!entry) return this.env.showMessage('Nothing to restore: no write deleted bookmarks', 'error');
    let first = -1;
    let restored = 0;
    this.env.rewrite((lines) => {
      const r = restoreEntry(lines, entry);
      first = r.firstLine;
      restored = r.restored;
      return { lines: r.lines, message: '' };
    });
    this.restoring = entry.time;
    if (first !== -1) this.env.jumpToLine(first);
    const when = new Date(entry.time).toLocaleString();
    this.env.showMessage(`Restored ${plural(restored, 'bookmark')} deleted ${when}, as new lines (+). :w recreates them`);
  }

  /** :export: save the bookmarks on screen as a bookmarks HTML file. */
  exportFile() {
    if (!this.tree) return;
    const nodes = this.rootId !== undefined ? [findNode(this.tree, this.rootId)!] : (this.tree.children ?? []);
    const blob = new Blob([exportHtml(nodes)], { type: 'text/html' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `bookmarks-${new Date().toISOString().slice(0, 10)}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    this.env.showMessage(`Saved ${a.download}. Chrome and other browsers can import it`);
  }

  /** Enter: open a bookmark's URL; on a folder, open or close its fold. */
  enter(toggleFold: () => void) {
    const view = this.env.view();
    const line = view.state.doc.lineAt(view.state.selection.main.head);
    const l = parseBookmarkLine(line.text, line.number - 1);
    if ('message' in l || l.kind !== 'node') return;
    const info = l.id !== undefined ? this.base?.nodes.get(l.id) : undefined;
    if (info?.folder || (!info && l.text.endsWith('/'))) return toggleFold();
    const at = l.text.lastIndexOf(URL_SEP);
    const typed = at !== -1 ? l.text.slice(at + 1).trim() : this.bufferView() === 'urls' || !info ? l.text : undefined;
    const url = (typed !== undefined ? normalizeUrl(typed) : undefined) ?? info?.url;
    if (url) this.env.openUrl(url);
  }

  /** Whether a buffer line is a folder: an existing one, or a new line ending in `/`. */
  isFolderLine(text: string): boolean {
    const l = parseBookmarkLine(text, 0);
    if ('message' in l || l.kind !== 'node') return false;
    const info = l.id !== undefined ? this.base?.nodes.get(l.id) : undefined;
    return info ? info.folder : l.groupId !== undefined || isNewFolder(l.text);
  }

  /** Counts for the status line. */
  stats(): { bookmarks: number; folders: number; dup: number } {
    const s = this.state();
    let bookmarks = 0;
    let folders = 0;
    const counts = new Map<string, number>();
    if (!s || !this.base) return { bookmarks, folders, dup: 0 };
    const view = this.bufferView();
    for (let i = 1; i <= s.doc.lines; i++) {
      const raw = s.doc.line(i).text;
      const m = BOOKMARK_LINES.pattern.exec(raw);
      const info = m ? this.base.nodes.get(m[2]!) : undefined;
      if (info?.folder) {
        folders++;
        continue;
      }
      if (!info || info.separator) continue;
      bookmarks++;
      const text = m![3]!;
      const at = text.lastIndexOf(URL_SEP);
      const url = at !== -1 ? text.slice(at + 1).trim() : view === 'urls' ? text.trim() : info.url;
      if (url) counts.set(duplicateKey(url), (counts.get(duplicateKey(url)) ?? 0) + 1);
    }
    let dup = 0;
    for (const n of counts.values()) if (n > 1) dup += n;
    return { bookmarks, folders, dup };
  }

  /** Re-apply the context, for example after the window was resized. */
  refreshContext() {
    const view = this.env.view();
    view.dispatch({ effects: setBookmarkContext.of({ ...view.state.field(bookmarkContext), titleWidth: this.env.titleWidth() }) });
  }
}

export function bookmarkSections(p: BookmarkPlan): Section[] {
  const out: Section[] = [];
  if (p.warnings.length) out.push(['Warning', p.warnings, 'warn']);
  for (const s of SECTIONS) {
    const items = p.changes.filter((c) => c.section === s).map((c) => c.text);
    if (items.length) out.push([s, items]);
  }
  return out;
}

const HISTORY_DROPPED = '. Older :undowrite history was dropped: storage was full';

/** `shortened`: older :undowrite history was dropped to make room for this write's. */
export function appliedMessage(p: BookmarkPlan, shortened = false): string {
  const n = (s: BookmarkSection) => p.changes.filter((c) => c.section === s).length;
  const parts = [
    n('Create') && `created ${n('Create')}`,
    n('Move') && `moved ${n('Move')}`,
    n('Rename') && `renamed ${n('Rename')}`,
    n('Change URL') && `changed ${plural(n('Change URL'), 'URL')}`,
    n('Delete') && `deleted ${n('Delete')}`,
  ].filter(Boolean);
  const undo = n('Delete') ? '. :undowrite restores what was deleted' : '';
  return `Applied: ${parts.join(', ')}${undo}${shortened ? HISTORY_DROPPED : ''}`;
}
