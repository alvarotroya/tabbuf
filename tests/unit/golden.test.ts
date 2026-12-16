import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { planBookmarks } from '../../src/core/bookmarks/plan';
import { renderBookmarks } from '../../src/core/bookmarks/render';
import type { BookmarkNode } from '../../src/core/bookmarks/types';
import { planBuffer } from '../../src/core/plan';
import { render, viewOptions, type View } from '../../src/core/render';
import { NO_GROUP, type WindowState } from '../../src/core/types';

/**
 * Golden cases: a window or bookmark tree, an edited buffer, and what planning it gives.
 * Each line of a `.jsonl` file is one case. `UPDATE_GOLDEN=1 pnpm test` rewrites the
 * `expected` fields from the current code; review the diff before committing it.
 */
const update = process.env.UPDATE_GOLDEN === '1';

interface Case<I> {
  name: string;
  view: View;
  buffer: string[];
  expected?: unknown;
  input: I;
}

function corpus<T extends { name: string; view: View; buffer: string[]; expected?: unknown }>(file: string, run: (c: T) => unknown) {
  const at = path.join(import.meta.dirname, 'golden', file);
  const cases = readFileSync(at, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as T);
  describe(file, () => {
    for (const c of cases) {
      it(c.name, () => {
        const actual = run(c);
        if (update) c.expected = actual;
        else expect(actual).toEqual(c.expected);
      });
    }
    if (update) it('is rewritten', () => writeFileSync(at, cases.map((c) => JSON.stringify(c)).join('\n') + '\n'));
  });
}

type TabCase = Omit<Case<never>, 'input'> & {
  window: { tabs: (Partial<WindowState['tabs'][number]> & { id: number })[]; groups: WindowState['groups'] };
};

corpus<TabCase>('tabs.jsonl', (c) => {
  const state: WindowState = {
    windowId: 1,
    tabs: c.window.tabs.map((t) => ({ title: '', url: '', pinned: false, active: false, groupId: NO_GROUP, ...t })),
    groups: c.window.groups,
  };
  const rendered = render(state, viewOptions(c.view));
  const r = planBuffer(state, { ...rendered, urlView: c.view === 'urls' }, c.buffer.join('\n'));
  if (!r.ok) return { errors: r.errors.map((e) => `${e.line}: ${e.message}`) };
  return {
    changes: r.plan.changes,
    ...(r.plan.ignored.length ? { ignored: r.plan.ignored.map((e) => `${e.line}: ${e.message}`) } : {}),
    ...(r.plan.warnings.length ? { warnings: r.plan.warnings.map((e) => `${e.line}: ${e.message}`) } : {}),
  };
});

type BookmarkCase = Omit<Case<never>, 'input'> & { tree: BookmarkNode };

const TAB = { title: 'Some tab', url: 'https://tab.example.com/' };

corpus<BookmarkCase>('bookmarks.jsonl', (c) => {
  const rendered = renderBookmarks(c.tree, { view: c.view });
  const r = planBookmarks(rendered, c.buffer.join('\n'), c.view, (id) => (id === 42 ? TAB : undefined));
  if (!r.ok) return { errors: r.errors.map((e) => `${e.line}: ${e.message}`) };
  return {
    changes: r.plan.changes.map((ch) => `${ch.section}: ${ch.text}`),
    ...(r.plan.warnings.length ? { warnings: r.plan.warnings } : {}),
  };
});
