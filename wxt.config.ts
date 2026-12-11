import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: '.',
  manifest: {
    name: 'tabbuf',
    description: 'Edit your tabs as a text buffer with Vim keys, then write to apply.',
    minimum_chrome_version: '104',
    permissions: ['tabs', 'tabGroups', 'favicon', 'storage'],
    action: { default_title: 'Edit tabs (tabbuf)' },
    commands: {
      'open-manager': {
        suggested_key: { default: 'Alt+Shift+O' },
        description: 'Edit the tabs of the current window',
      },
    },
  },
});
