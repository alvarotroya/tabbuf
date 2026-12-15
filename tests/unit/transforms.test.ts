import { describe, expect, it } from 'vitest';
import { dedupLines, domainOf, groupByDomain, sortLines, type TabInfo } from '../../src/core/transforms';

const tabs: Record<number, TabInfo> = {
  1: { url: 'https://mail.example.com/', pinned: true, active: false },
  2: { url: 'https://github.com/b', pinned: false, active: false },
  3: { url: 'https://www.github.com/a', pinned: false, active: false },
  4: { url: 'https://news.site/x', pinned: false, active: true },
  5: { url: 'https://github.com/b#readme', pinned: false, active: false },
  6: { url: 'https://docs.rs/', pinned: false, active: false },
  7: { url: 'https://docs.rs/', pinned: false, active: false },
};
const lookup = (id: number) => tabs[id];

describe('sortLines', () => {
  const buffer = ['/1 Mail', '/4 zeta', '/2 Beta', '## G (blue)', '    /7 b', '    /6 A', '/3 alpha'];
  const all = (o: Parameters<typeof sortLines>[3]) => sortLines(buffer, 0, buffer.length - 1, o, lookup);

  it('sorts each run by title, case-insensitively, keeping pinned tabs and groups', () => {
    expect(all({ key: 'title', reverse: false })).toEqual([
      '/1 Mail',
      '/2 Beta',
      '/4 zeta',
      '## G (blue)',
      '    /6 A',
      '    /7 b',
      '/3 alpha',
    ]);
  });

  it('reverses', () => {
    expect(all({ key: 'title', reverse: true }).slice(1, 3)).toEqual(['/4 zeta', '/2 Beta']);
  });

  it('sorts by url and by domain', () => {
    expect(all({ key: 'url', reverse: false }).slice(1, 3)).toEqual(['/2 Beta', '/4 zeta']);
    expect(all({ key: 'domain', reverse: false }).slice(1, 3)).toEqual(['/2 Beta', '/4 zeta']);
  });

  it('only touches the given range', () => {
    expect(sortLines(buffer, 4, 5, { key: 'title', reverse: false }, lookup)).toEqual([
      ...buffer.slice(0, 4),
      '    /6 A',
      '    /7 b',
      '/3 alpha',
    ]);
  });
});

describe('groupByDomain', () => {
  it('groups ungrouped tabs sharing a domain at the first one', () => {
    const r = groupByDomain(['/1 Mail', '/2 B', '/4 News', '/3 A', '/6 Docs'], lookup);
    expect(r.lines).toEqual(['/1 Mail', '## github.com', '    /2 B', '    /3 A', '/4 News', '/6 Docs']);
    expect(r.groups).toBe(1);
  });

  it('adds to an existing group of the same name', () => {
    const r = groupByDomain(['/6 Docs', '/g9 ## docs.rs (red)', '    /7 Docs 2', '/2 B'], lookup);
    expect(r.lines).toEqual(['/g9 ## docs.rs (red)', '    /7 Docs 2', '    /6 Docs', '/2 B']);
  });

  it('leaves the buffer alone when nothing repeats', () => {
    const lines = ['/2 B', '/4 News'];
    expect(groupByDomain(lines, lookup)).toEqual({ lines, groups: 0 });
  });

  it('ignores non-web URLs', () => {
    expect(domainOf('chrome://extensions')).toBeUndefined();
    expect(domainOf('https://www.a.com/x')).toBe('a.com');
  });
});

describe('dedupLines', () => {
  it('keeps one tab per URL, ignoring fragments, preferring pinned then active then first', () => {
    const r = dedupLines(['/2 B', '/5 B readme', '/6 Docs', '## G', '    /7 Docs'], 0, 4, lookup);
    expect(r.lines).toEqual(['/2 B', '/6 Docs', '## G']);
    expect(r.removed).toBe(2);
  });

  it('prefers the active tab', () => {
    const local = (id: number) => (id === 7 ? { ...tabs[7]!, active: true } : tabs[id]);
    expect(dedupLines(['/6 Docs', '/7 Docs'], 0, 1, local).lines).toEqual(['/7 Docs']);
  });
});
