import { EditorSelection } from '@codemirror/state';
import { cursorAt } from './cursor';
import { showMessage } from './dialogs';
import type { EditorApp } from './state';
import { updateBar } from './status';
import { reload } from './tabs/buffer';
import { isModified } from './tabs/model';
import { swapState } from './vim';

/**
 * Put the tab or bookmark buffer on screen. The bookmark buffer is read, after asking for the
 * permission, the first time or when `path` names a folder to root it at.
 */
export async function switchTo(app: EditorApp, name: 'tabs' | 'bookmarks', path?: string, force = false, quiet = false) {
  const { bookmarks } = app;
  if (name === 'tabs') {
    if (app.active === 'tabs') return;
    await afterVimCommand();
    app.active = 'tabs';
    bookmarks.parked = swapState(app, app.parkedTabs!);
    app.parkedTabs = undefined;
  } else if (!bookmarks.loaded || path !== undefined) {
    if (app.active === 'bookmarks' && bookmarks.isModified() && !force) {
      return showMessage(app, 'E37: No write since last change (add ! to override)', 'error');
    }
    // Before any await: Firefox only shows the permission prompt during the key press.
    const permitted = bookmarks.permit();
    showMessage(app, 'Asking for permission to read and change your bookmarks…');
    if (!(await permitted)) {
      return showMessage(app, 'Tabspoon needs permission to read and change your bookmarks. :e bookmarks asks again', 'error');
    }
    const state = await bookmarks.open(path || undefined);
    if (typeof state === 'string') return showMessage(app, state, 'error');
    const previous = swapState(app, state);
    if (app.active === 'tabs') app.parkedTabs = previous;
    app.active = 'bookmarks';
    app.view.dispatch({ selection: EditorSelection.cursor(cursorAt(app.view.state.doc, 0)) });
  } else {
    if (app.active === 'bookmarks') return;
    await afterVimCommand();
    app.active = 'bookmarks';
    app.parkedTabs = swapState(app, bookmarks.parked!);
    bookmarks.parked = undefined;
  }
  updateBar(app);
  app.dom.help.dataset.buffer = app.active;
  app.view.focus();
  if (!quiet) showMessage(app, app.active === 'tabs' ? 'Tabs' : `${bookmarks.name()}: Ctrl-^ goes back to tabs`);
  if (app.active === 'tabs' && app.stale && !isModified(app)) await reload(app);
}

/**
 * Let the Vim command that asked for a switch (`:e tabs`, Ctrl-^) finish first: it still
 * works on the editor's adapter, which swapping the state replaces.
 */
function afterVimCommand(): Promise<void> {
  return new Promise((resolve) => queueMicrotask(resolve));
}

/** Ctrl-^ and :e #: the other buffer. */
export function alternate(app: EditorApp) {
  void switchTo(app, app.active === 'tabs' ? 'bookmarks' : 'tabs');
}
