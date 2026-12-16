import { POPUP_KEY, type PopupInfo } from '../src/browser/popup';
import { loadSettings } from '../src/settings';

const WIDTH = 760;
const HEIGHT = 540;

export default defineBackground(() => {
  chrome.commands.onCommand.addListener((command, tab) => {
    if (command === 'open-manager') void open(tab?.windowId);
  });
  chrome.action.onClicked.addListener((tab) => void open(tab.windowId));
  chrome.windows.onRemoved.addListener(async (windowId) => {
    const stored = (await chrome.storage.session.get(POPUP_KEY))[POPUP_KEY] as PopupInfo | undefined;
    if (stored?.windowId === windowId) await chrome.storage.session.remove(POPUP_KEY);
  });
  if (import.meta.env.VITE_E2E) {
    // End-to-end tests cannot press the shortcut, so they call this instead.
    (globalThis as { openManager?: typeof open }).openManager = open;
    // WebDriver cannot open extension pages in Firefox, so the tests drive the extension
    // from this window: it runs privileged calls and opens the editor.
    if (import.meta.env.FIREFOX) {
      chrome.runtime.onInstalled.addListener(() => {
        void chrome.windows.create({ url: chrome.runtime.getURL('/options.html?e2e-control') });
      });
    }
  }
});

let queue: Promise<void> = Promise.resolve();

/** Serialised, so a double press cannot create two popups. */
function open(fromWindowId: number | undefined): Promise<void> {
  queue = queue.then(() => openNow(fromWindowId)).catch((e) => console.error('tabspoon: could not open', e));
  return queue;
}

async function getPopup(): Promise<PopupInfo | undefined> {
  const stored = (await chrome.storage.session.get(POPUP_KEY))[POPUP_KEY] as PopupInfo | undefined;
  if (!stored) return undefined;
  try {
    await chrome.windows.get(stored.windowId);
    return stored;
  } catch {
    await chrome.storage.session.remove(POPUP_KEY);
    return undefined;
  }
}

async function popupTab(popup: PopupInfo): Promise<number | undefined> {
  const [tab] = await chrome.tabs.query({ windowId: popup.windowId });
  return tab?.id;
}

async function openNow(fromWindowId: number | undefined) {
  const popup = await getPopup();

  if (popup && fromWindowId === popup.windowId) {
    // Shortcut pressed inside the popup: the page closes itself unless it has unsaved changes.
    const tabId = await popupTab(popup);
    if (tabId !== undefined) await chrome.tabs.sendMessage(tabId, { type: 'toggle' }).catch(() => undefined);
    return;
  }

  const target = fromWindowId ?? (await chrome.windows.getLastFocused({ windowTypes: ['normal'] })).id;
  if (target === undefined) return;

  if ((await loadSettings()).openIn === 'tab') {
    await openTab(target);
    return;
  }

  if (popup) {
    await chrome.windows.update(popup.windowId, { focused: true });
    const tabId = await popupTab(popup);
    // The page switches windows itself, so it can refuse while it has unsaved changes.
    if (tabId !== undefined) await chrome.tabs.sendMessage(tabId, { type: 'retarget', target }).catch(() => undefined);
    return;
  }

  const anchor = await chrome.windows.get(target);
  const left = Math.round((anchor.left ?? 0) + ((anchor.width ?? WIDTH) - WIDTH) / 2);
  const top = Math.round((anchor.top ?? 0) + ((anchor.height ?? HEIGHT) - HEIGHT) / 3);
  const created = await chrome.windows.create({
    url: chrome.runtime.getURL(`/manager.html?window=${target}`),
    type: 'popup',
    width: WIDTH,
    height: HEIGHT,
    left,
    top,
    focused: true,
  });
  if (created?.id !== undefined) {
    await chrome.storage.session.set({ [POPUP_KEY]: { windowId: created.id, target } satisfies PopupInfo });
  }
}

/**
 * Tab mode: one editor tab per window. The shortcut opens it (at the end of the window,
 * so it never joins a group), switches to it, or closes it when it is already in front.
 */
async function openTab(windowId: number) {
  const base = chrome.runtime.getURL('/manager.html');
  const tabs = await chrome.tabs.query({ windowId });
  const editor = tabs.find((t) => t.url?.startsWith(base) && !t.url.includes('window='));
  const active = tabs.find((t) => t.active);

  if (editor?.id !== undefined && editor.active) {
    await chrome.tabs.sendMessage(editor.id, { type: 'toggle' }).catch(() => undefined);
    return;
  }
  if (editor?.id !== undefined) {
    // Remember where to return to on q.
    if (active?.id !== undefined) await chrome.tabs.sendMessage(editor.id, { type: 'from', tabId: active.id }).catch(() => undefined);
    await chrome.tabs.update(editor.id, { active: true });
    await chrome.windows.update(windowId, { focused: true });
    return;
  }
  const from = active?.id !== undefined ? `?from=${active.id}` : '';
  await chrome.tabs.create({ windowId, url: `${base}${from}`, active: true });
}
