/**
 * What differs between Chrome and Firefox. The browser is fixed at build time
 * (`wxt build -b firefox`), so the other browser's branch is left out of the bundle. Code
 * outside src/browser asks here instead of checking the browser itself.
 */
import { firefoxCannotOpen } from '../core/parse';

export const FIREFOX = import.meta.env.FIREFOX === true;

export const BROWSER_NAME = FIREFOX ? 'Firefox' : 'Chrome';

/**
 * The icon for a page. Chrome serves any page's favicon from its own cache. Firefox has no
 * such service, but reports an open tab's icon as a `data:` URL. Other addresses are left
 * out: loading them would contact the site. Undefined when there is no icon.
 */
export function faviconUrl(pageUrl: string, tabFavicon?: string): string | undefined {
  if (FIREFOX) return tabFavicon?.startsWith('data:image/') ? tabFavicon : undefined;
  const url = new URL(chrome.runtime.getURL('/_favicon/'));
  url.searchParams.set('pageUrl', pageUrl || 'about:blank');
  url.searchParams.set('size', '16');
  return url.href;
}

/**
 * Why the browser will not open a URL in a tab, or undefined when it will. Checked while
 * planning, so the error shows before anything is applied.
 */
export function cannotOpen(url: string): string | undefined {
  return FIREFOX ? firefoxCannotOpen(url) : undefined;
}

export function openShortcutSettings(): Promise<unknown> {
  if (FIREFOX) {
    // Firefox 137+; not in @types/chrome.
    return (chrome.commands as unknown as { openShortcutSettings(): Promise<void> }).openShortcutSettings();
  }
  return chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
}

const BOOKMARKS = { permissions: ['bookmarks'] as chrome.runtime.ManifestPermission[] };

/**
 * Ask for the optional bookmarks permission. Call it straight from a key or click handler,
 * before any `await`: Firefox only shows the prompt while handling user input. When the
 * permission is already held it resolves to true without asking. Firefox refuses to request
 * a permission that is not optional, as in the test build, so a refusal falls back to
 * whether it is held.
 */
export function requestBookmarks(): Promise<boolean> {
  try {
    return chrome.permissions.request(BOOKMARKS).catch(hasBookmarks);
  } catch {
    return hasBookmarks();
  }
}

export function hasBookmarks(): Promise<boolean> {
  return chrome.permissions.contains(BOOKMARKS).catch(() => false);
}
