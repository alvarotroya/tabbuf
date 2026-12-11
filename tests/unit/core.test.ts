import { describe, expect, it } from 'vitest';
import { normalizeUrl, parse } from '../../src/core/parse';
import { plan, planBuffer, rearrangedSince, type Plan } from '../../src/core/plan';
import { render } from '../../src/core/render';
import { NO_GROUP, type WindowState } from '../../src/core/types';

function tab(id: number, title: string, extra: Partial<WindowState['tabs'][number]> = {}) {
  return { id, title, url: `https://example.com/${id}`, pinned: false, active: false, groupId: NO_GROUP, ...extra };
}

const state: WindowState = {
  windowId: 1,
  tabs: [
    tab(1, 'Mail', { pinned: true }),
    tab(2, 'GitHub'),
    tab(3, 'oil.nvim', { groupId: 10 }),
    tab(4, 'Vimium', { groupId: 10 }),
    tab(5, 'Amazon'),
  ],
  groups: [{ id: 10, title: 'Research', color: 'blue', collapsed: false }],
};

const base = render(state);

function edit(f: (lines: string[]) => string[]): Plan {
  const result = plan(state, base.titles, parse(f(base.text.split('\n')).join('\n')).lines);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.plan;
}

function errorsOf(f: (lines: string[]) => string[]) {
  const parsed = parse(f(base.text.split('\n')).join('\n'));
  const result = plan(state, base.titles, parsed.lines);
  return [...parsed.errors, ...(result.ok ? [] : result.errors)];
}

describe('render', () => {
  it('renders tabs, group headers and indentation', () => {
    expect(base.text).toBe(
      ['/1 Mail', '/2 GitHub', '/g10 ## Research (blue)', '    /3 oil.nvim', '    /4 Vimium', '/5 Amazon'].join('\n'),
    );
  });

  it('round-trips without changes', () => {
    expect(edit((l) => l).changes).toEqual([]);
  });

  it('flattens multi-line and empty titles', () => {
    const r = render({ windowId: 1, groups: [], tabs: [tab(1, 'a\nb'), tab(2, '  ')] });
    expect(r.text).toBe('/1 a b\n/2 https://example.com/2');
  });
});

describe('plan', () => {
  it('closes deleted tabs', () => {
    const p = edit((l) => l.filter((x) => !x.includes('/2 ')));
    expect(p.closeIds).toEqual([2]);
    expect(p.changes).toEqual([{ kind: 'close', tabId: 2, title: 'GitHub' }]);
  });

  it('reports a moved tab once', () => {
    const p = edit((l) => [l[0]!, l[5]!, l[1]!, l[2]!, l[3]!, l[4]!]);
    expect(p.changes.filter((c) => c.kind === 'move')).toEqual([{ kind: 'move', title: 'Amazon' }]);
  });

  it('moves a tab into a group by indenting', () => {
    const p = edit((l) => [l[0]!, l[2]!, l[3]!, l[4]!, '    ' + l[5]!, l[1]!]);
    expect(p.entries.map((e) => e.group)).toEqual([undefined, 'g10', 'g10', 'g10', undefined]);
    expect(p.changes).toContainEqual({ kind: 'regroup', title: 'Amazon', from: undefined, to: 'Research' });
  });

  it('moves an unindented tab out of the middle of its group', () => {
    const p = edit((l) => l.map((x) => (x.includes('/3 ') ? x.trim() : x)));
    expect(p.entries.map((e) => [e.tab.kind === 'existing' && e.tab.tabId, e.group])).toEqual([
      [1, undefined],
      [2, undefined],
      [3, undefined],
      [4, 'g10'],
      [5, undefined],
    ]);
  });

  it('ungroups by unindenting', () => {
    const p = edit((l) => l.map((x) => (x.includes('/4 ') ? x.trim() : x)));
    expect(p.changes).toEqual([{ kind: 'regroup', title: 'Vimium', from: 'Research', to: undefined }]);
  });

  it('renames, recolours and collapses a group', () => {
    const p = edit((l) => l.map((x) => (x.startsWith('/g10') ? '/g10 ## Reading (green, collapsed)' : x)));
    expect(p.changes).toEqual([
      { kind: 'rename-group', from: 'Research', to: 'Reading' },
      { kind: 'recolor-group', name: 'Reading', from: 'blue', to: 'green' },
      { kind: 'collapse-group', name: 'Reading', collapsed: true },
    ]);
  });

  it('creates a new group', () => {
    const p = edit((l) => [l[0]!, '## Shop (orange)', '    ' + l[5]!, ...l.slice(1, 5)]);
    expect(p.groups[0]).toMatchObject({ key: 'new1', name: 'Shop', color: 'orange' });
    expect(p.changes).toContainEqual({ kind: 'create-group', name: 'Shop', color: 'orange', size: 1 });
  });

  it('merges tabs into the group above when a header is deleted', () => {
    const p = edit((l) => [...l.slice(0, 5), '## Other (red)', '    /5 Amazon']);
    const p2 = edit((l) => [...l.slice(0, 5), '    /5 Amazon']);
    expect(p.groups).toHaveLength(2);
    expect(p2.entries.at(-1)!.group).toBe('g10');
  });

  it('opens new tabs from URLs and duplicates pasted lines', () => {
    const p = edit((l) => [...l, 'example.org/x', l[1]!]);
    expect(p.entries.at(-2)!.tab).toEqual({ kind: 'open', url: 'https://example.org/x', line: 6 });
    expect(p.entries.at(-1)!.tab).toEqual({ kind: 'duplicate', sourceId: 2, line: 7 });
  });

  it('removes an existing group whose tabs all left', () => {
    const p = edit((l) => l.filter((x) => !/\/[34] /.test(x)));
    expect(p.changes).toContainEqual({ kind: 'remove-group', name: 'Research' });
  });

  it('skips tabs closed while editing', () => {
    const current = { ...state, tabs: state.tabs.filter((t) => t.id !== 5) };
    const result = plan(state, base.titles, parse(base.text).lines, current);
    expect(result.ok && result.plan.warnings).toHaveLength(1);
    expect(result.ok && result.plan.closeIds).toEqual([]);
  });
});

describe('errors', () => {
  it('rejects edited tab titles', () => {
    expect(errorsOf((l) => l.map((x) => x.replace('GitHub', 'Code')))[0]).toMatchObject({ line: 1 });
  });

  it('rejects indented lines without a group', () => {
    expect(errorsOf((l) => ['    ' + l[0]!.trim(), ...l.slice(1)])[0]?.message).toMatch(/Pinned|no group/);
    expect(errorsOf((l) => [l[0]!, '    ' + l[1]!, ...l.slice(2)])[0]?.message).toMatch(/no group/);
  });

  it('rejects empty new groups, bad colours, non-URLs and misplaced pinned tabs', () => {
    expect(errorsOf((l) => [...l, '## Empty'])[0]?.message).toMatch(/no tabs/);
    expect(errorsOf((l) => l.map((x) => x.replace('(blue)', '(teal)')))[0]?.message).toMatch(/teal/);
    expect(errorsOf((l) => [...l, 'just words'])[0]?.message).toMatch(/not a URL/);
    expect(errorsOf((l) => [...l.slice(1), l[0]!])[0]?.message).toMatch(/Pinned/);
  });
});

describe('normalizeUrl', () => {
  it.each([
    ['https://a.com', 'https://a.com/'],
    ['a.com', 'https://a.com/'],
    ['docs.a.com/x?y=1', 'https://docs.a.com/x?y=1'],
    ['localhost:3000', 'http://localhost:3000/'],
    ['chrome://extensions', 'chrome://extensions'],
    ['hello', undefined],
    ['two words.com', undefined],
  ])('%s', (input, expected) => expect(normalizeUrl(input)).toBe(expected));
});

describe('review regressions', () => {
  it('keeps a tab whose title starts with ## a tab', () => {
    const s2: WindowState = { windowId: 1, groups: [], tabs: [tab(1, '## Notes'), tab(2, 'B')] };
    const r = render(s2);
    const result = planBuffer(s2, r.titles, r.text);
    expect(result.ok && result.plan.changes).toEqual([]);
  });

  it('never reports success when a line fails to parse', () => {
    const result = planBuffer(state, base.titles, base.text.replace('(blue)', '(teal)'));
    expect(result.ok).toBe(false);
  });

  it('rejects scripts and other unknown schemes', () => {
    expect(normalizeUrl('javascript:alert(1)')).toBeUndefined();
    expect(normalizeUrl('TODO:fix')).toBeUndefined();
  });

  it('detects a window rearranged while editing, but not opened or closed tabs', () => {
    const moved = { ...state, tabs: [state.tabs[0]!, state.tabs[4]!, ...state.tabs.slice(1, 4)] };
    const renamed = { ...state, groups: [{ ...state.groups[0]!, title: 'Other' }] };
    const opened = { ...state, tabs: [...state.tabs, tab(9, 'New')] };
    const closed = { ...state, tabs: state.tabs.slice(1) };
    const retitled = { ...state, tabs: state.tabs.map((t) => ({ ...t, title: t.title + '!' })) };
    expect(rearrangedSince(state, moved)).toBe(true);
    expect(rearrangedSince(state, renamed)).toBe(true);
    expect(rearrangedSince(state, opened)).toBe(false);
    expect(rearrangedSince(state, closed)).toBe(false);
    expect(rearrangedSince(state, retitled)).toBe(false);
  });
});
