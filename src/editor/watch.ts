import { getCM } from '@replit/codemirror-vim';
import type { EditorApp } from './state';
import { updateBar } from './status';
import { reload } from './tabs/buffer';
import { isModified } from './tabs/model';

/** Re-render the tab buffer when the window's tabs or groups change, or mark it stale. */
export function watchWindow(app: EditorApp) {
  let timer: number | undefined;
  const changed = (wid?: number) => {
    if (app.busy || (wid !== undefined && wid !== app.windowId)) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (app.busy) return;
      const mode = getCM(app.view)?.state.vim;
      const inNormalMode = mode && !mode.insertMode && !mode.visualMode;
      if (!isModified(app) && inNormalMode) void reload(app);
      else {
        app.stale = true;
        updateBar(app);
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
    if (id === app.windowId && app.isPopup) window.close();
  });
}
