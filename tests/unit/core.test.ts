import { describe, expect, it } from 'vitest';
import { firefoxCannotOpen, normalizeUrl, parse } from '../../src/core/parse';
import { isSimple, plan, planBuffer, rearrangedSince, type Plan } from '../../src/core/plan';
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

const base = render(state, { urls: false });

function edit(f: (lines: string[]) => string[]): Plan {
  const result = plan(state, base, parse(f(base.text.split('\n')).join('\n')).lines);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.plan;
}

function errorsOf(f: (lines: string[]) => string[]) {
  const parsed = parse(f(base.text.split('\n')).join('\n'));
  const result = plan(state, base, parsed.lines);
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
    const r = render({ windowId: 1, groups: [], tabs: [tab(1, 'a\nb'), tab(2, '  ')] }, { urls: false });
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
    const result = plan(state, base, parse(base.text).lines, current);
    expect(result.ok && result.plan.warnings).toHaveLength(1);
    expect(result.ok && result.plan.closeIds).toEqual([]);
  });
});

describe('URL view', () => {
  const urls = render(state, { urls: true, titles: false });
  const write = (f: (lines: string[]) => string[]) =>
    planBuffer(state, { ...urls, urlView: true }, f(urls.text.split('\n')).join('\n'));

  it('renders each tab as its URL and round-trips', () => {
    expect(urls.text.split('\n')[1]).toBe('/2 https://example.com/2');
    const r = write((l) => l);
    expect(r.ok && r.plan.changes).toEqual([]);
  });

  it('navigates an edited URL and rejects a broken one', () => {
    const r = write((l) => l.map((x) => x.replace('example.com/2', 'example.org/2')));
    expect(r.ok && r.plan.navigate).toEqual([{ tabId: 2, url: 'https://example.org/2' }]);
    const bad = write((l) => l.map((x) => x.replace('https://example.com/2', 'oops')));
    expect(!bad.ok && bad.errors[0]).toMatchObject({ line: 1, message: '"oops" is not a URL' });
  });

  it('closes, moves and duplicates tabs as in the other views', () => {
    const r = write((l) => [l[0]!, l[5]!, l[1]!, l[1]!, l[2]!, l[3]!]);
    expect(r.ok && r.plan.changes.map((c) => c.kind).sort()).toEqual(['close', 'duplicate', 'move']);
  });
});

describe('URLs', () => {
  const shown = render(state);
  const withUrls = (f: (lines: string[]) => string[], current?: WindowState) =>
    planBuffer(state, shown, f(shown.text.split('\n')).join('\n'), current);

  it('renders the URL after a tab character and round-trips', () => {
    expect(shown.text.split('\n')[1]).toBe('/2 GitHub\thttps://example.com/2');
    const r = withUrls((l) => l);
    expect(r.ok && r.plan.changes).toEqual([]);
  });

  it('navigates a tab whose URL was edited', () => {
    const r = withUrls((l) => l.map((x) => x.replace('example.com/2', 'example.org/new')));
    expect(r.ok && r.plan.navigate).toEqual([{ tabId: 2, url: 'https://example.org/new' }]);
    expect(r.ok && r.plan.changes).toEqual([
      { kind: 'navigate', tabId: 2, title: 'GitHub', from: 'https://example.com/2', to: 'https://example.org/new' },
    ]);
  });

  it('shows the live URL as the one being replaced', () => {
    const current = { ...state, tabs: state.tabs.map((t) => (t.id === 2 ? { ...t, url: 'https://moved.com/' } : t)) };
    const r = withUrls((l) => l.map((x) => x.replace('example.com/2', 'example.org/new')), current);
    expect(r.ok && r.plan.changes[0]).toMatchObject({ from: 'https://moved.com/' });
  });

  it('rejects an invalid URL and an emptied one', () => {
    const bad = withUrls((l) => l.map((x) => x.replace('https://example.com/2', 'not a url')));
    expect(!bad.ok && bad.errors[0]).toMatchObject({ line: 1, message: '"not a url" is not a URL' });
    const empty = withUrls((l) => l.map((x) => x.replace('https://example.com/2', '')));
    expect(!empty.ok && empty.errors[0]?.message).toMatch(/empty/);
  });

  it('treats a line without URL as unchanged, and a line replaced by a URL as navigation', () => {
    const hidden = withUrls((l) => l.map((x) => x.replace(/\t.*$/, '')));
    expect(hidden.ok && hidden.plan.changes).toEqual([]);
    const replaced = withUrls((l) => l.map((x) => (x.startsWith('/2 ') ? '/2 example.org' : x)));
    expect(replaced.ok && replaced.plan.navigate).toEqual([{ tabId: 2, url: 'https://example.org/' }]);
  });

  it('opens the edited URL of a pasted copy instead of duplicating', () => {
    const r = withUrls((l) => [...l, l[1]!.replace('example.com/2', 'example.org/copy')]);
    expect(r.ok && r.plan.entries.at(-1)!.tab).toEqual({ kind: 'open', url: 'https://example.org/copy', line: 6 });
    expect(r.ok && r.plan.navigate).toEqual([]);
  });

  it('opens a new line by its last field', () => {
    const r = withUrls((l) => [...l, 'Some title\texample.org/x']);
    expect(r.ok && r.plan.entries.at(-1)!.tab).toEqual({ kind: 'open', url: 'https://example.org/x', line: 6 });
  });

  it('ignores edited titles and reports them', () => {
    const r = withUrls((l) => l.map((x) => x.replace('GitHub', 'Code')));
    expect(r.ok && r.plan.changes).toEqual([]);
    expect(r.ok && r.plan.ignored).toEqual([{ line: 1, message: 'Title edits are ignored: "Code"' }]);
    const hidden = planBuffer(state, base, base.text.replace('GitHub', 'Code'));
    expect(hidden.ok && hidden.plan.ignored).toHaveLength(1);
  });

  it('does not check URLs it did not render', () => {
    const odd: WindowState = { windowId: 1, groups: [], tabs: [tab(1, 'Data', { url: 'data:text/html,a b' })] };
    const r = render(odd);
    expect(r.text).toBe('/1 Data');
    const result = planBuffer(odd, r, r.text);
    expect(result.ok && result.plan.changes).toEqual([]);
  });

  it('counts only safe edits as simple', () => {
    const move = withUrls((l) => [l[0]!, l[5]!, ...l.slice(1, 5)]);
    const nav = withUrls((l) => l.map((x) => x.replace('example.com/2', 'example.org/new')));
    expect(move.ok && isSimple(move.plan)).toBe(true);
    expect(nav.ok && isSimple(nav.plan)).toBe(false);
  });
});

describe('errors', () => {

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

describe('URLs the browser will not open', () => {
  it('Firefox refuses privileged pages and files, but opens web pages and about:blank', () => {
    for (const url of ['about:config', 'chrome://browser/content/browser.xhtml', 'file:///tmp/a.txt', 'view-source:https://a.com/']) {
      expect(firefoxCannotOpen(url)).toMatch(/^Firefox does not let extensions open/);
    }
    for (const url of ['https://a.com/', 'http://localhost:3000/', 'about:blank']) expect(firefoxCannotOpen(url)).toBeUndefined();
  });

  // #46: the line passed planning and failed in apply, after other actions had run.
  it('fail planning, for new lines and for edited URLs', () => {
    const shown = { ...base, cannotOpen: firefoxCannotOpen };
    const errors = (lines: string[]) => {
      const result = planBuffer(state, shown, lines.join('\n'));
      return result.ok ? [] : result.errors;
    };
    const l = base.text.split('\n');
    expect(errors([...l, 'about:config'])).toEqual([{ line: l.length, message: 'Firefox does not let extensions open about: pages: "about:config"' }]);
    expect(errors([l[0]!, '/2 file:///tmp/a.txt', ...l.slice(2)])[0]?.line).toBe(1);
    expect(errors([...l, 'https://a.com/', 'about:blank'])).toEqual([]);
    // Unchanged tabs on such pages are not checked.
    expect(planBuffer(state, shown, base.text).ok).toBe(true);
  });
});

describe('review regressions', () => {
  it('keeps a tab whose title starts with ## a tab', () => {
    const s2: WindowState = { windowId: 1, groups: [], tabs: [tab(1, '## Notes'), tab(2, 'B')] };
    const r = render(s2);
    const result = planBuffer(s2, r, r.text);
    expect(result.ok && result.plan.changes).toEqual([]);
  });

  it('never reports success when a line fails to parse', () => {
    const result = planBuffer(state, base, base.text.replace('(blue)', '(teal)'));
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
