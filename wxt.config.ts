import { resolve } from 'node:path';
import { defineConfig } from 'wxt';

/**
 * Test builds: `VITE_E2E=1` makes bookmarks a required permission, since tests cannot answer
 * the prompt; `VITE_E2E=optional` keeps the shipping manifest. Both expose test hooks.
 */
const e2e = process.env.VITE_E2E;
const requiredBookmarks = e2e === '1';

/**
 * Extension pages load only their own files. Custom CSS cannot fetch remote images or fonts,
 * which could otherwise send tab URLs (favicon `src`, `title` attributes) to a server through
 * attribute selectors. Inline styles are allowed for CodeMirror and custom CSS; `data:` covers
 * Firefox favicons. The dev server needs its websocket.
 */
function contentSecurityPolicy(serve: boolean): string {
  const devServer = serve ? ' http://localhost:* ws://localhost:*' : '';
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    `connect-src 'self'${devServer}`,
    "object-src 'none'",
    "base-uri 'none'",
  ].join('; ');
}

export default defineConfig({
  srcDir: '.',
  // A separate folder, so the test build never ends up in a store zip or a loaded unpacked build.
  outDir: e2e === 'optional' ? '.output-e2e-optional' : e2e ? '.output-e2e' : '.output',
  // Firefox gets the same MV3 manifest as Chrome.
  manifestVersion: 3,
  zip: {
    // Sources zip for AMO review: everything needed to rebuild, nothing generated.
    excludeSources: ['.github/**', '.claude/**', 'docs/**', 'store/**', 'tests/**', 'test-results/**', 'playwright-report/**'],
  },
  hooks: {
    // Ship the licence inside every zip.
    'build:publicAssets': (_wxt, files) => {
      files.push({ absoluteSrc: resolve('LICENSE'), relativeDest: 'LICENSE' });
    },
  },
  manifest: ({ browser, command }) => {
    const firefox = browser === 'firefox';
    return {
      name: 'Tabspoon',
      description: 'Edit your tabs as a text buffer with Vim keys, then write to apply.',
      // `favicon` is Chrome's favicon service; Firefox has none and shows the tab's own icon.
      permissions: ['tabs', 'tabGroups', ...(firefox ? [] : (['favicon'] as const)), 'storage', ...(requiredBookmarks ? (['bookmarks'] as const) : [])],
      // Asked for the first time the bookmark buffer opens (:e bookmarks), so installing and
      // updating show no extra warning.
      optional_permissions: requiredBookmarks ? [] : ['bookmarks'],
      content_security_policy: { extension_pages: contentSecurityPolicy(command === 'serve') },
      action: { default_title: 'Edit tabs (Tabspoon)' },
      commands: {
        'open-manager': {
          suggested_key: { default: 'Alt+Shift+O' },
          description: 'Edit the tabs of the current window',
        },
      },
      ...(firefox
        ? {
            // Desktop only: Firefox for Android has neither bookmarks nor tab groups.
            browser_specific_settings: {
              gecko: {
                id: 'tabspoon@alvarotroya.github.io',
                // Tab groups need 139; data_collection_permissions is read from 140 on desktop
                // and 142 on Android, and web-ext lint wants the later one.
                strict_min_version: '142.0',
                data_collection_permissions: { required: ['none'] },
              },
            },
          }
        : { minimum_chrome_version: '104' }),
    };
  },
});
