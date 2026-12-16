import type { EditorState } from '@codemirror/state';
import { CodeMirror, getCM } from '@replit/codemirror-vim';
import { foldedEnd, openLineIndent } from './folding';
import { setNumbers } from './setup';
import type { EditorApp } from './state';
import { updateBar } from './status';

/** Follow Vim's mode and pending keys for the status line. */
export function watchMode(app: EditorApp) {
  const cm = getCM(app.view);
  if (!cm) return;
  app.mode = 'normal';
  app.pendingKeys = '';
  // Linewise operators (dd, yy, >>) take a closed fold as a whole; see the Vim library patch.
  const hooks = cm as unknown as { foldedEnd: (line: number) => number; openLineIndent: (line: number, after: boolean) => string };
  hooks.foldedEnd = (line) => foldedEnd(app.view.state, line);
  // `o` after a folder or group header indents one level, as a child.
  hooks.openLineIndent = (line, after) =>
    openLineIndent(app.view.state, line, after, (text) =>
      app.active === 'bookmarks' ? app.bookmarks.isFolderLine(text) : /^\s*\/g\d+ /.test(text),
    );
  cm.on('vim-mode-change', (e: { mode: string; subMode?: string }) => {
    app.mode = e.mode + (e.subMode === 'linewise' ? ' line' : e.subMode === 'blockwise' ? ' block' : '');
    updateBar(app);
  });
  // Signalled after the key was handled; a finished command has cleared the status by then.
  cm.on('vim-keypress', () => {
    const state = cm.state.vim;
    app.pendingKeys = state && !state.insertMode ? (state.status ?? '') : '';
    updateBar(app);
  });
  cm.on('vim-command-done', () => {
    app.pendingKeys = '';
    updateBar(app);
  });
}

/**
 * Replace the editor's state, as a buffer switch or a reload does, and return the one it had.
 * Vim's adapter is recreated by setState, so it is wired again here. Before that:
 * - Vim's `:` panel is closed: a state brought back with the panel marked open shows an
 *   empty panel, and `:` then has nowhere to put its input.
 * - Positions the old adapter tracks (the jump list) are dropped: they are offsets into the
 *   old document and would be read against the new one.
 */
export function swapState(app: EditorApp, next: EditorState): EditorState {
  const cm = getCM(app.view);
  if (cm) {
    if (cm.state.dialog) {
      cm.state.dialog.remove();
      cm.state.dialog = null;
      CodeMirror.signal(cm, 'dialog');
    }
    for (const mark of Object.values((cm as unknown as { marks: Record<string, { offset: number | null }> }).marks)) mark.offset = null;
  }
  const previous = app.view.state;
  app.view.setState(next);
  watchMode(app);
  setNumbers(app, app.numbers);
  return previous;
}
