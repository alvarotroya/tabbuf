import { POPUP_KEY, type PopupInfo } from '../browser/popup';
import { cursorTabId } from './cursor';
import { showMessage } from './dialogs';
import type { EditorApp } from './state';
import { anyModified, isModified } from './tabs/model';

/** q and :q: close the editor unless something is unsaved. */
export function close(app: EditorApp, force = false): void {
  if (!force && anyModified(app)) {
    const { bookmarks } = app;
    const which = isModified(app) ? (bookmarks.loaded && bookmarks.isModified() ? 'tabs and bookmarks' : 'tabs') : 'bookmarks';
    showMessage(app, `E37: No write since last change in ${which} (:wa writes both, add ! to discard)`, 'error');
    return;
  }
  app.closing = true;
  if (app.isPopup) window.close();
  else void closeTab(app);
}

/** Tab mode: go back to the tab the editor was opened from, then close the editor. */
async function closeTab(app: EditorApp, goTo = app.fromTabId) {
  if (goTo !== undefined) await chrome.tabs.update(goTo, { active: true }).catch(() => undefined);
  if (app.selfTabId !== undefined) await chrome.tabs.remove(app.selfTabId);
}

/** Enter on a bookmark: open it in a new tab, and close the editor unless something is unsaved. */
export async function openBookmark(app: EditorApp, url: string) {
  const tab = await chrome.tabs.create({ windowId: app.windowId, url, active: true });
  if (anyModified(app)) return showMessage(app, 'Opened in a new tab. The editor stays open: there are unsaved changes');
  app.closing = true;
  if (app.isPopup) {
    await chrome.windows.update(app.windowId, { focused: true });
    window.close();
  } else await closeTab(app, tab.id);
}

/** Enter on a tab line: switch to that tab and close the editor. */
export async function goToTab(app: EditorApp) {
  const id = cursorTabId(app.view.state);
  if (id === undefined) return;
  try {
    await chrome.tabs.update(id, { active: true });
    await chrome.windows.update(app.windowId, { focused: true });
    app.closing = true;
    if (app.isPopup) window.close();
    else await closeTab(app, id);
  } catch {
    showMessage(app, 'That tab no longer exists. Ctrl-L to reload', 'error');
  }
}

/** The shortcut was pressed in another window while this popup is open. */
export function retarget(app: EditorApp, target: number) {
  if (target === app.windowId) return;
  if (anyModified(app)) {
    showMessage(app, 'Unsaved changes for the previous window: :w to apply or :q! to discard, then try again', 'error');
    return;
  }
  if (app.popupWindowId !== undefined) {
    void chrome.storage.session.set({ [POPUP_KEY]: { windowId: app.popupWindowId, target } satisfies PopupInfo });
  }
  app.closing = true;
  location.replace(`?window=${target}`);
}
