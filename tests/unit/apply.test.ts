import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyPlan } from '../../src/browser/apply';
import { INDENT } from '../../src/core/render';
import { planBuffer, type Plan } from '../../src/core/plan';
import { render } from '../../src/core/render';
import { GROUP_COLORS, NO_GROUP, type TabState, type WindowState } from '../../src/core/types';
import { FakeWindow } from './fakes';

const tab = (id: number, extra: Partial<TabState> = {}): TabState => ({
  id,
  title: `Tab ${id}`,
  url: `https://example.com/${id}`,
  pinned: false,
  active: false,
  groupId: NO_GROUP,
  ...extra,
});

/** Plan an edited buffer against `state` and apply it to a fake of that window. */
async function write(state: WindowState, edit: (lines: string[]) => string[]) {
  const rendered = render(state, { urls: false });
  const result = planBuffer(state, rendered, edit(rendered.text.split('\n')).join('\n'));
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  const fake = new FakeWindow(state);
  const { failures } = await applyPlan(result.plan, state, state.windowId, undefined, fake);
  return { fake, failures, plan: result.plan };
}

/** The window as `title [group title]` lines, for readable expectations. */
const layout = (fake: FakeWindow) =>
  fake.tabs.map((t) => (t.groupId === NO_GROUP ? t.title : `${t.title} [${fake.groupInfo.get(t.groupId)?.title}]`));

/** Chrome's invariants: pinned tabs first, each group's tabs next to each other. */
function expectChromeRules(fake: FakeWindow) {
  const pinned = fake.tabs.map((t) => t.pinned);
  expect(pinned).toEqual([...pinned].sort((a, b) => Number(b) - Number(a)));
  const seen = new Set<number>();
  fake.tabs.forEach((t, i) => {
    if (t.groupId === NO_GROUP || fake.tabs[i - 1]?.groupId === t.groupId) return;
    expect(seen.has(t.groupId), `group ${t.groupId} is split`).toBe(false);
    seen.add(t.groupId);
  });
}

describe('applyPlan', () => {
  const state: WindowState = {
    windowId: 1,
    tabs: [tab(1, { pinned: true }), tab(2), tab(3, { groupId: 10 }), tab(4, { groupId: 10 }), tab(5)],
    groups: [{ id: 10, title: 'Research', color: 'blue', collapsed: false }],
  };

  it('closes, opens, moves and regroups', async () => {
    const { fake, failures } = await write(state, (l) => [l[0]!, l[5]!, l[2]!, l[4]!, l[3]!, 'https://new.example.com/']);
    expect(failures).toEqual([]);
    expect(layout(fake)).toEqual(['Tab 1', 'Tab 5', 'Tab 4 [Research]', 'Tab 3 [Research]', 'https://new.example.com/']);
    expectChromeRules(fake);
  });

  it('creates and names a new group', async () => {
    const { fake, failures } = await write(state, (l) => [l[0]!, '## Later (red)', INDENT + l[1]!, INDENT + l[5]!, ...l.slice(2, 5)]);
    expect(failures).toEqual([]);
    expect(layout(fake)).toEqual(['Tab 1', 'Tab 2 [Later]', 'Tab 5 [Later]', 'Tab 3 [Research]', 'Tab 4 [Research]']);
    expect([...fake.groupInfo.values()].find((g) => g.title === 'Later')?.color).toBe('red');
  });

  it('moves only the tabs outside the longest run that kept its order', async () => {
    const many: WindowState = { windowId: 1, tabs: Array.from({ length: 8 }, (_, i) => tab(i + 1)), groups: [] };
    // The first tab to the end: one move, not seven.
    let { fake, failures } = await write(many, (l) => [...l.slice(1), l[0]!]);
    expect(failures).toEqual([]);
    expect(layout(fake)).toEqual(['Tab 2', 'Tab 3', 'Tab 4', 'Tab 5', 'Tab 6', 'Tab 7', 'Tab 8', 'Tab 1']);
    expect(fake.calls.filter((c) => c === 'move')).toHaveLength(1);
    // Swapping two tabs: two moves, the other six keep their order.
    ({ fake, failures } = await write(many, (l) => [l[0]!, l[5]!, ...l.slice(2, 5), l[1]!, ...l.slice(6)]));
    expect(failures).toEqual([]);
    expect(layout(fake).slice(0, 7)).toEqual(['Tab 1', 'Tab 6', 'Tab 3', 'Tab 4', 'Tab 5', 'Tab 2', 'Tab 7']);
    expect(fake.calls.filter((c) => c === 'move')).toHaveLength(2);
    // Reversed: all but one.
    ({ fake, failures } = await write(many, (l) => [...l].reverse()));
    expect(failures).toEqual([]);
    expect(layout(fake)).toEqual(['Tab 8', 'Tab 7', 'Tab 6', 'Tab 5', 'Tab 4', 'Tab 3', 'Tab 2', 'Tab 1']);
    expect(fake.calls.filter((c) => c === 'move')).toHaveLength(7);
  });

  it('reports a call that fails and goes on', async () => {
    const rendered = render(state, { urls: false });
    const result = planBuffer(state, rendered, [...rendered.text.split('\n'), 'https://a.example.com/', 'https://b.example.com/'].join('\n'));
    const fake = new FakeWindow(state);
    fake.create = async (p) => {
      if (p.url.includes('a.example')) throw new Error('Cannot open');
      return FakeWindow.prototype.create.call(fake, p);
    };
    const { failures } = await applyPlan((result as { plan: Plan }).plan, state, 1, undefined, fake);
    expect(failures).toEqual(['Open https://a.example.com/: Cannot open']);
    expect(layout(fake).at(-1)).toBe('https://b.example.com/');
  });

  it('closes the remaining tabs one by one when the batch is refused', async () => {
    const fake = new FakeWindow(state);
    const rendered = render(state, { urls: false });
    const result = planBuffer(state, rendered, rendered.text.split('\n').filter((l) => !/\/[25] /.test(l)).join('\n'));
    const remove = fake.remove.bind(fake);
    fake.remove = async (ids) => {
      if (Array.isArray(ids)) throw new Error('batch refused');
      return remove(ids);
    };
    const { failures } = await applyPlan((result as { plan: Plan }).plan, state, 1, undefined, fake);
    expect(failures).toEqual([]);
    expect(layout(fake)).toEqual(['Tab 1', 'Tab 3 [Research]', 'Tab 4 [Research]']);
  });
});

/** A window as Chrome keeps it: pinned tabs first, each group's tabs together. */
const windowState: fc.Arbitrary<WindowState> = fc
  .record({
    pinned: fc.nat({ max: 2 }),
    segments: fc.array(fc.option(fc.record({ size: fc.integer({ min: 1, max: 3 }), color: fc.constantFrom(...GROUP_COLORS) }), { freq: 2 }), {
      maxLength: 6,
    }),
  })
  .map(({ pinned, segments }) => {
    let id = 1;
    const tabs: TabState[] = Array.from({ length: pinned }, () => tab(id++, { pinned: true }));
    const groups: WindowState['groups'] = [];
    for (const s of segments) {
      if (!s) {
        tabs.push(tab(id++));
        continue;
      }
      const groupId = 100 + groups.length;
      groups.push({ id: groupId, title: `G${groupId}`, color: s.color, collapsed: false });
      for (let i = 0; i < s.size; i++) tabs.push(tab(id++, { groupId }));
    }
    return { windowId: 1, tabs, groups };
  });

type Segment = { group?: 'new' | number; lines: string[] };

/**
 * A valid edit of a rendered window: keep some tabs, reorder pinned and unpinned tabs among
 * themselves, add new URL lines, and put the unpinned lines into runs that are ungrouped,
 * in an existing group (each at most once) or in a new group.
 */
const edited = windowState.chain((state) => {
  const rendered = render(state, { urls: false });
  const lineOf = new Map(rendered.lines.flatMap((ref, i) => (ref.kind === 'tab' ? [[ref.id, rendered.text.split('\n')[i]!.trim()]] : [])));
  const headerOf = new Map(rendered.lines.flatMap((ref, i) => (ref.kind === 'group' ? [[ref.id, rendered.text.split('\n')[i]!]] : [])));
  const pinned = state.tabs.filter((t) => t.pinned).map((t) => lineOf.get(t.id)!);
  const unpinned = state.tabs.filter((t) => !t.pinned).map((t) => lineOf.get(t.id)!);
  return fc
    .record({
      pinned: fc.shuffledSubarray(pinned),
      unpinned: fc.shuffledSubarray(unpinned),
      opened: fc.nat({ max: 2 }),
      cuts: fc.array(fc.nat({ max: 8 }), { maxLength: 4 }),
      kinds: fc.array(fc.oneof(fc.constant(undefined), fc.constant('new' as const), fc.constantFrom(...state.groups.map((g) => g.id), 0)), {
        minLength: 5,
        maxLength: 5,
      }),
    })
    .map(({ pinned, unpinned, opened, cuts, kinds }) => {
      const lines = [...unpinned, ...Array.from({ length: opened }, (_, i) => `https://open${i}.example.com/`)];
      const bounds = [...new Set(cuts.map((c) => Math.min(c, lines.length)))].sort((a, b) => a - b);
      const used = new Set<number>();
      const segments: Segment[] = [];
      let from = 0;
      [...bounds, lines.length].forEach((to, i) => {
        if (to <= from) return;
        let group: Segment['group'] = kinds[i] === 0 ? undefined : kinds[i];
        if (typeof group === 'number' && used.has(group)) group = 'new';
        if (typeof group === 'number') used.add(group);
        segments.push({ group, lines: lines.slice(from, to) });
        from = to;
      });
      const text = [
        ...pinned,
        ...segments.flatMap((s, i) =>
          s.group === undefined
            ? s.lines
            : [s.group === 'new' ? `## New${i} (green)` : headerOf.get(s.group)!, ...s.lines.map((l) => INDENT + l)],
        ),
      ];
      return { state, rendered, text: text.join('\n') };
    });
});

describe('applyPlan properties', () => {
  it('leaves the window as the plan says, with no failures', async () => {
    await fc.assert(
      fc.asyncProperty(edited, async ({ state, rendered, text }) => {
        const result = planBuffer(state, rendered, text);
        if (!result.ok) throw new Error(`plan failed: ${JSON.stringify(result.errors)}\n${text}`);
        const p = result.plan;
        const fake = new FakeWindow(state);
        const { failures } = await applyPlan(p, state, 1, undefined, fake);
        expect(failures).toEqual([]);
        expectChromeRules(fake);

        // Tabs in plan order, each existing tab by id and each new one by URL.
        const urlOf = new Map(state.tabs.map((t) => [t.id, t.url]));
        const want = p.entries.map((e) => (e.tab.kind === 'existing' ? urlOf.get(e.tab.tabId) : e.tab.kind === 'open' ? e.tab.url : undefined));
        expect(fake.tabs.map((t) => t.url)).toEqual(want);
        const ids = p.entries.map((e) => (e.tab.kind === 'existing' ? e.tab.tabId : undefined));
        fake.tabs.forEach((t, i) => {
          if (ids[i] !== undefined) expect(t.id).toBe(ids[i]);
        });

        // Groups: the same plan group is the same browser group, with the header's name and
        // colour, and ungrouped stays ungrouped. (A group whose tabs all closed is gone in
        // Chrome, so its header makes a new group with the same name.)
        const browserGroup = new Map<string, number>();
        p.entries.forEach((e, i) => {
          const g = fake.tabs[i]!.groupId;
          if (!e.group) return expect(g).toBe(NO_GROUP);
          expect(g).not.toBe(NO_GROUP);
          if (browserGroup.has(e.group)) expect(g).toBe(browserGroup.get(e.group));
          browserGroup.set(e.group, g);
        });
        expect(new Set(browserGroup.values()).size).toBe(browserGroup.size);
        for (const g of p.groups) {
          const info = browserGroup.has(g.key) ? fake.groupInfo.get(browserGroup.get(g.key)!) : undefined;
          if (!info) continue;
          expect(info.title).toBe(g.name);
          if (g.color) expect(info.color).toBe(g.color);
        }
      }),
      { numRuns: 300 },
    );
  });
});
