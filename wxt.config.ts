import { defineConfig } from 'wxt';

const e2e = process.env.VITE_E2E === '1';

export default defineConfig({
  srcDir: '.',
  manifest: {
    name: 'tabbuf',
    description: 'Edit your tabs as a text buffer with Vim keys, then write to apply.',
    minimum_chrome_version: '104',
    permissions: ['tabs', 'tabGroups', 'favicon', 'storage', ...(e2e ? (['bookmarks'] as const) : [])],
    // Asked for the first time the bookmark buffer opens (:e bookmarks), so installing and
    // updating show no extra warning. End-to-end tests cannot answer the prompt.
    optional_permissions: e2e ? [] : ['bookmarks'],
    action: { default_title: 'Edit tabs (tabbuf)' },
    commands: {
      'open-manager': {
        suggested_key: { default: 'Alt+Shift+O' },
        description: 'Edit the tabs of the current window',
      },
    },
  },
});
