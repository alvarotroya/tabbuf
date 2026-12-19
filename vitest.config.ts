import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text-summary', 'html', 'json-summary'],
      // The pure core is unit tested; the editor and browser layers mostly end to end.
      thresholds: { 'src/core/**': { statements: 95, branches: 85, functions: 95, lines: 95 } },
    },
  },
});
