import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyBookmarkPlan } from '../../src/browser/bookmarks';
import { planBookmarks } from '../../src/core/bookmarks/plan';
import { renderBookmarks } from '../../src/core/bookmarks/render';
import { sortBookmarkLines } from '../../src/core/bookmarks/transforms';
import type { BookmarkNode } from '../../src/core/bookmarks/types';
import { BOOKMARK_LINES, TAB_LINES, lineId } from '../../src/core/ids';
import { planBuffer } from '../../src/core/plan';
import { render, viewOptions, type View } from '../../src/core/render';
import { moveLines, sortLines, switchView } from '../../src/core/transforms';
import { GROUP_COLORS, NO_GROUP, type TabState, type WindowState } from '../../src/core/types';
import { FakeApi, MemoryJournal } from './fakes';

const view = fc.constantFrom<View>('both', 'titles', 'urls');

/** Titles as browsers report them: anything, including tabs, line breaks and buffer syntax. */
const title = fc.oneof(
  fc.string({ maxLength: 30 }),
  fc.constantFrom('', '## Not a group', '/12 not an id', '/bmenu________ x', 'a\tb', 'line\nbreak', 'Folder/', '---', '   '),
);
const url = fc.oneof(
  { weight: 8, arbitrary: fc.webUrl({ withQueryParameters: true, withFragments: true }) },
  fc.constantFrom('', 'about:blank', 'chrome://newtab/', 'data:text/plain,a b', 'file:///tmp/x.txt'),
);

/** A window as browsers keep it: pinned tabs first, each group's tabs next to each other. */
const windowState: fc.Arbitrary<WindowState> = fc
  .record({
    pinned: fc.array(fc.record({ title, url }), { maxLength: 2 }),
    segments: fc.array(
      fc.oneof(
        fc.record({ title, url }).map((t) => ({ tabs: [t] })),
        fc.record({
          tabs: fc.array(fc.record({ title, url }), { minLength: 1, maxLength: 3 }),
          group: fc.record({ title, color: fc.constantFrom(...GROUP_COLORS), collapsed: fc.boolean() }),
        }),
      ),
      { maxLength: 6 },
    ),
  })
  .map(({ pinned, segments }) => {
    let id = 1;
    const tabs: TabState[] = pinned.map((t) => ({ ...t, id: id++, pinned: true, active: false, groupId: NO_GROUP }));
    const groups: WindowState['groups'] = [];
    for (const s of segments) {
      const groupId = 'group' in s && s.group ? 100 + groups.length : NO_GROUP;
      if ('group' in s && s.group) groups.push({ id: groupId, ...s.group });
      for (const t of s.tabs) tabs.push({ ...t, id: id++, pinned: false, active: false, groupId });
    }
    if (tabs[0]) tabs[0].active = true;
    return { windowId: 1, tabs, groups };
  });

/** A bookmark tree, with Chrome's numeric ids or Firefox's GUIDs and separators. */
const bookmarkTree = (firefox: boolean): fc.Arbitrary<BookmarkNode> => {
  const leaf = fc.oneof(
    { weight: 4, arbitrary: fc.record({ title, url: url.filter((u) => u !== '') }) },
    { weight: firefox ? 1 : 0, arbitrary: fc.constant({ separator: true as const }) },
  );
  const { node } = fc.letrec<{ node: unknown; folder: unknown }>((tie) => ({
    node: fc.oneof({ depthSize: 'small', withCrossShrink: true }, leaf, tie('folder')),
    folder: fc.record({ title, children: fc.array(tie('node'), { maxLength: 4 }) }),
  }));
  return fc.array(node, { maxLength: 6 }).map((children) => {
    let next = 0;
    const newId = () => (firefox ? `g${String(next++).padStart(11, '0')}` : String(100 + next++));
    type Raw = { title?: string; url?: string; separator?: true; children?: Raw[] };
    const build = (r: Raw): BookmarkNode => {
      if (r.separator) return { id: newId(), title: '', type: 'separator' };
      if (r.children) return { id: newId(), title: r.title!, children: r.children.map(build), ...(firefox ? { type: 'folder' } : {}) };
      return { id: newId(), title: r.title!, url: r.url!, ...(firefox ? { type: 'bookmark' } : {}) };
    };
    const tops = firefox ? ['toolbar_____', 'unfiled_____'] : ['1', '2'];
    return {
      id: firefox ? 'root________' : '0',
      title: '',
      children: [
        { id: tops[0]!, title: 'Bookmarks bar', children: (children as Raw[]).map(build) },
        { id: tops[1]!, title: 'Other bookmarks', children: [] },
      ],
    };
  });
};
const anyTree = fc.boolean().chain(bookmarkTree);

const changesOf = (r: ReturnType<typeof planBuffer>) => (r.ok ? { changes: r.plan.changes, ignored: r.plan.ignored } : { errors: r.errors });

describe('tab buffer properties', () => {
  it('an unedited buffer plans nothing, in every view', () => {
    fc.assert(
      fc.property(windowState, view, (state, v) => {
        const rendered = render(state, viewOptions(v));
        const r = planBuffer(state, { ...rendered, urlView: v === 'urls' }, rendered.text);
        expect(changesOf(r)).toEqual({ changes: [], ignored: [] });
      }),
    );
  });

  it('switching views changes no meaning', () => {
    fc.assert(
      fc.property(windowState, view, view, (state, from, to) => {
        const rendered = render(state, viewOptions(from));
        const text = switchView(rendered.text.split('\n'), rendered, from, to, TAB_LINES).join('\n');
        const r = planBuffer(state, { ...rendered, urlView: to === 'urls' }, text);
        expect(changesOf(r)).toEqual({ changes: [], ignored: [] });
      }),
    );
  });

  it(':sort is idempotent', () => {
    fc.assert(
      fc.property(windowState, fc.constantFrom('title', 'url', 'domain') as fc.Arbitrary<'title'>, fc.boolean(), (state, key, reverse) => {
        const lines = render(state).text.split('\n');
        const tabs = new Map(state.tabs.map((t) => [t.id, t]));
        const sort = (l: string[]) => sortLines(l, 0, l.length - 1, { key, reverse }, (id) => tabs.get(id));
        const once = sort(lines);
        expect(sort(once)).toEqual(once);
        expect([...once].sort()).toEqual([...lines].sort());
      }),
    );
  });

  it(':m moves a block and moving it back restores the buffer', () => {
    fc.assert(
      fc.property(
        fc.array(fc.string(), { minLength: 1, maxLength: 10 }),
        fc.nat(),
        fc.nat(),
        fc.nat(),
        (lines, a, b, c) => {
          const from = a % lines.length;
          const to = from + (b % (lines.length - from));
          const address = c % (lines.length + 1);
          const moved = moveLines(lines, from, to, address, false);
          if (typeof moved === 'string') return;
          const size = to - from + 1;
          const at = address <= from ? address : address - size;
          const back = moveLines(moved, at, at + size - 1, at < from ? from + size : from, false);
          expect(back).toEqual(lines);
        },
      ),
    );
  });
});

describe('hidden ids', () => {
  it('read back what was written', () => {
    const bookmarkId = fc.oneof(fc.nat().map(String), fc.stringMatching(/^[\w-]{12}$/));
    fc.assert(
      fc.property(fc.nat(), bookmarkId, fc.string(), (n, b, rest) => {
        expect(lineId(`/${n} ${rest}`)?.id).toEqual({ kind: 'tab', id: n });
        expect(lineId(`    /g${n} ${rest}`)?.id).toEqual({ kind: 'group', id: n });
        expect(lineId(`/b${b} ${rest}`)?.id).toEqual({ kind: 'bookmark', id: b });
      }),
    );
  });
});

describe('bookmark buffer properties', () => {
  it('an unedited buffer plans nothing, in every view', () => {
    fc.assert(
      fc.property(anyTree, view, (tree, v) => {
        const rendered = renderBookmarks(tree, { view: v });
        const r = planBookmarks(rendered, rendered.text, v);
        expect(r.ok ? r.plan.changes : r.errors).toEqual([]);
      }),
    );
  });

  it('switching views changes no meaning', () => {
    fc.assert(
      fc.property(anyTree, view, view, (tree, from, to) => {
        const rendered = renderBookmarks(tree, { view: from });
        const text = switchView(rendered.text.split('\n'), rendered, from, to, BOOKMARK_LINES).join('\n');
        const r = planBookmarks(rendered, text, to);
        expect(r.ok ? r.plan.changes : r.errors).toEqual([]);
      }),
    );
  });

  it(':sort is idempotent and keeps every line', () => {
    fc.assert(
      fc.property(anyTree, fc.constantFrom('title', 'url', 'domain') as fc.Arbitrary<'title'>, (tree, key) => {
        const rendered = renderBookmarks(tree, { view: 'both' });
        const lines = rendered.text.split('\n');
        const sort = (l: string[]) => sortBookmarkLines(l, 0, l.length - 1, { key, reverse: false }, rendered.nodes, 'both');
        const once = sort(lines);
        expect(sort(once)).toEqual(once);
        expect([...once].sort()).toEqual([...lines].sort());
      }),
    );
  });

  it('writing a sorted buffer leaves the tree as the buffer shows it', async () => {
    await fc.assert(
      fc.asyncProperty(anyTree, async (tree) => {
        const rendered = renderBookmarks(tree, { view: 'both' });
        const lines = rendered.text.split('\n');
        const sorted = sortBookmarkLines(lines, 0, lines.length - 1, { key: 'title', reverse: true }, rendered.nodes, 'both');
        const r = planBookmarks(rendered, sorted.join('\n'), 'both');
        if (!r.ok) throw new Error(JSON.stringify(r.errors));
        const api = new FakeApi(structuredClone(tree));
        const { failures } = await applyBookmarkPlan(r.plan, rendered.nodes, api, new MemoryJournal());
        expect(failures).toEqual([]);
        expect(renderBookmarks(api.root, { view: 'both' }).text).toBe(sorted.join('\n'));
      }),
    );
  });
});
