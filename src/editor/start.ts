import { EditorView, placeholder } from '@codemirror/view';
import type { PopupMessage } from '../browser/popup';
import { viewOf } from '../core/render';
import { applyLook, loadSettings, onSettingsChanged, saveSettings } from '../settings';
import { BookmarkBuffer } from './bookmarks/buffer';
import { close, openBookmark, retarget } from './close';
import { setupCompletion } from './commandLine';
import { jumpToLine, rewrite } from './cursor';
import { confirmSections, showHelp, showMessage } from './dialogs';
import { defineVimCommands } from './exCommands';
import { makeState, refused } from './setup';
import { EditorApp } from './state';
import { updateBar } from './status';
import { setContext } from './tabs/decorations';
import { reload } from './tabs/buffer';
import { anyModified, context, titleWidth } from './tabs/model';
import { uncaughtMessage } from './ui';
import { swapState } from './vim';
import { watchWindow } from './watch';

function createBookmarkBuffer(app: EditorApp): BookmarkBuffer {
  return new BookmarkBuffer(
    {
      view: () => app.view,
      active: () => app.active === 'bookmarks',
      swapState: (state) => swapState(app, state),
      makeState: (text, own) =>
        makeState(app, text, 0, [
          EditorView.contentAttributes.of({ 'aria-label': 'Bookmarks buffer' }),
          placeholder('No bookmarks. Type a URL on an indented line and :w to add one'),
          own,
        ]),
      showMessage: (text, kind) => showMessage(app, text, kind),
      confirm: (title, sections) => confirmSections(app, title, sections),
      rewrite: (fn) => rewrite(app, fn),
      updateBar: () => updateBar(app),
      jumpToLine: (line) => jumpToLine(app, line),
      titleWidth: () => titleWidth(app),
      tabs: (id) => {
        const t = app.base.tabs.find((tab) => tab.id === id);
        return t && { title: t.title, url: t.url };
      },
      initialView: () => app.settings.bookmarkView,
      saveView: (v) => void saveSettings({ bookmarkView: v }),
      openUrl: (url) => void openBookmark(app, url),
    },
    refused(app),
  );
}

async function main(app: EditorApp) {
  app.settings = await loadSettings();
  applyLook(app.settings);
  const key = app.isPopup ? 'popup' : 'tab';
  app.chosenView = viewOf({ urls: app.settings.showUrls[key], titles: app.settings.showTitles[key] });
  onSettingsChanged((next) => {
    app.settings = next;
    applyLook(next);
    if (app.view && app.active === 'tabs') app.view.dispatch({ effects: setContext.of(context(app)) });
    else if (app.view) app.bookmarks.refreshContext();
  });
  app.bookmarks = createBookmarkBuffer(app);
  const self = await chrome.tabs.getCurrent();
  app.windowId = app.requestedWindowId || self?.windowId || (await chrome.windows.getCurrent()).id!;
  app.selfTabId = self?.windowId === app.windowId ? self.id : undefined;
  app.popupWindowId = self?.windowId;
  defineVimCommands(app);
  setupCompletion(app);
  void app.bookmarks.peek();
  await reload(app);
  app.view.focus();
  watchWindow(app);
  if (!app.settings.seenHelp) {
    showHelp(app);
    void saveSettings({ seenHelp: true });
  }

  chrome.runtime.onMessage.addListener((msg: PopupMessage) => {
    if (msg.type === 'toggle') close(app);
    if (msg.type === 'retarget' && app.isPopup) retarget(app, msg.target);
    if (msg.type === 'from') app.fromTabId = msg.tabId;
  });
  if (app.isPopup) {
    window.addEventListener('blur', () => {
      setTimeout(() => {
        if (!document.hasFocus() && !anyModified(app) && app.dom.confirm.hidden) window.close();
      }, 100);
    });
  }
  window.addEventListener('beforeunload', (e) => {
    if (anyModified(app) && !app.closing) e.preventDefault();
  });
  window.addEventListener('focus', () => app.view.focus());

  // The Vim prompt returns focus to the buffer before running the command. If the command
  // throws (an invalid pattern in :s), Enter's default action would then split a line.
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Enter' && (e.target as HTMLElement).closest?.('.cm-vim-panel')) e.preventDefault();
    },
    true,
  );
  window.addEventListener('error', (e) => showMessage(app, uncaughtMessage(e.message), 'error'));
}

/** Start the editor page. */
export function startEditor() {
  const app = new EditorApp(location.search, document);
  void main(app).catch((e) => showMessage(app, `Could not load the window: ${e instanceof Error ? e.message : e}`, 'error'));
}
