import type { Panel } from '@codemirror/view';
import type { View } from '../core/render';
import type { EditorApp } from './state';
import { bufferStats, bufferView, isModified } from './tabs/model';
import { plural } from './ui';

const VIEW_NAMES: Record<View, string> = { both: 'titles+urls', titles: 'titles', urls: 'urls' };

function span(text: string, cls: string) {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = text;
  return s;
}

/** Redraw the status line for the buffer on screen. */
export function updateBar(app: EditorApp) {
  if (!app.statusDom || !app.view) return;
  if (app.active === 'bookmarks') return updateBookmarkBar(app);
  const { base, view, mode } = app;
  const groups = new Set(base.tabs.map((t) => t.groupId).filter((g) => g !== -1)).size;
  const { dup, edited } = bufferStats(app);
  const line = view.state.doc.lineAt(view.state.selection.main.head).number;
  const modified = isModified(app);
  const left = span('', 'tb-status-left');
  left.append(span(mode.toUpperCase(), `tb-mode tb-mode-${mode.split(' ')[0]}`));
  left.append(span(modified ? 'tabspoon [+]' : 'tabspoon', 'tb-name'));
  if (app.stale) left.append(span(`window changed · ${modified ? ':e! reloads, dropping your edits' : 'Ctrl-L reloads'}`, 'tb-stale'));
  left.append(span(VIEW_NAMES[bufferView(app)], 'tb-view'));
  left.append(hints([':w', 'apply', true], ['q', 'close'], ['gd', 'URLs'], ['gD', 'titles'], ['g?', 'help', true]));
  const parts = [plural(base.tabs.length, 'tab'), plural(groups, 'group')];
  if (dup) parts.push(`${dup} dup`);
  if (edited) parts.push(`~${edited}`);
  parts.push(`${line}/${view.state.doc.lines}`);
  const right = span(parts.join(' · '), 'tb-status-right');
  if (app.pendingKeys) right.prepend(span(app.pendingKeys, 'tb-pending'));
  app.statusDom.replaceChildren(left, right);
}

function updateBookmarkBar(app: EditorApp) {
  const { bookmarks, view, mode } = app;
  const { bookmarks: count, folders, dup } = bookmarks.stats();
  const line = view.state.doc.lineAt(view.state.selection.main.head).number;
  const left = span('', 'tb-status-left');
  left.append(span(mode.toUpperCase(), `tb-mode tb-mode-${mode.split(' ')[0]}`));
  left.append(span(bookmarks.name() + (bookmarks.isModified() ? ' [+]' : ''), 'tb-name'));
  if (bookmarks.stale) {
    const how = bookmarks.isModified() ? ':e! reloads, dropping your edits' : 'Ctrl-L reloads';
    left.append(span(`bookmarks changed · ${how}`, 'tb-stale'));
  }
  left.append(span(VIEW_NAMES[bookmarks.bufferView()], 'tb-view'));
  left.append(hints([':w', 'apply', true], ['Ctrl-^', 'tabs'], ['za', 'fold'], ['g?', 'help', true]));
  const parts = [plural(count, 'bookmark'), plural(folders, 'folder')];
  if (dup) parts.push(`${dup} dup`);
  parts.push(`${line}/${view.state.doc.lines}`);
  const right = span(parts.join(' · '), 'tb-status-right');
  if (app.pendingKeys) right.prepend(span(app.pendingKeys, 'tb-pending'));
  app.statusDom!.replaceChildren(left, right);
}

/** The status line, as a CodeMirror panel under the buffer. */
export function statusPanel(app: EditorApp): () => Panel {
  return () => {
    const dom = document.createElement('div');
    dom.className = 'tb-status';
    dom.setAttribute('role', 'status');
    app.statusDom = dom;
    queueMicrotask(() => updateBar(app));
    return {
      dom,
      update: (u) => {
        if (u.docChanged || u.selectionSet) updateBar(app);
      },
    };
  };
}

/**
 * Key hints such as `:w apply · q close`, each key in a <kbd>. Narrow windows, such as the
 * popup, show only the essential ones; the first hint must be essential, since each later
 * one draws its own separator.
 */
function hints(...pairs: [key: string, what: string, essential?: boolean][]): HTMLElement {
  const el = span('', 'tb-hints');
  for (const [key, what, essential] of pairs) {
    const hint = span('', essential ? 'tb-hint' : 'tb-hint tb-hint-more');
    const kbd = document.createElement('kbd');
    kbd.textContent = key;
    hint.append(kbd, ` ${what}`);
    el.append(hint);
  }
  return el;
}
