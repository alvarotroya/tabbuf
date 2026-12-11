import { POPUP_KEY, type PopupInfo } from '../src/browser/popup';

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
  if (import.meta.env.VITE_E2E === '1') {
    // End-to-end tests cannot press the shortcut, so they call this instead.
    (globalThis as { openManager?: typeof open }).openManager = open;
  }
});

let queue: Promise<void> = Promise.resolve();

/** Serialised, so a double press cannot create two popups. */
function open(fromWindowId: number | undefined): Promise<void> {
  queue = queue.then(() => openNow(fromWindowId)).catch((e) => console.error('tabbuf: could not open', e));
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
