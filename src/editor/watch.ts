import type { EditorApp } from './state';
import { updateBar } from './status';
import { reload } from './tabs/buffer';
import { isModified } from './tabs/model';
import { vimIdle, whenVimIdle } from './vim';

/**
 * Re-render the tab buffer when the window's tabs or groups change, or mark it stale.
 * A buffer with edits, or one in the middle of a Vim command (an open `:` prompt, a pending
 * operator), is not re-rendered: an unedited one is, once Vim is idle again.
 */
export function watchWindow(app: EditorApp) {
  let timer: number | undefined;
  const markStale = () => {
    app.stale = true;
    updateBar(app);
  };
  const settle = () => {
    // A write is running; the reload after it clears the mark.
    if (app.busy) return markStale();
    if (isModified(app)) return markStale();
    if (vimIdle(app)) return void reload(app);
    markStale();
    whenVimIdle(app, schedule);
  };
  const schedule = () => {
    clearTimeout(timer);
    timer = window.setTimeout(settle, 150);
  };
  const changed = (wid?: number) => {
    if (wid !== undefined && wid !== app.windowId) return;
    if (app.busy) return markStale();
    schedule();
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
    if (id === app.windowId && app.isPopup) window.close();
  });
}
