import { describe, expect, it } from 'vitest';
import { restoreEntry, type JournalEntry } from '../../src/core/bookmarks/journal';
import { planBookmarks } from '../../src/core/bookmarks/plan';
import { renderBookmarks } from '../../src/core/bookmarks/render';
import type { BookmarkNode } from '../../src/core/bookmarks/types';
import { isFolderText, parse } from '../../src/core/parse';
import { planBuffer } from '../../src/core/plan';
import { render } from '../../src/core/render';
import { cleanUrl, dedupLines } from '../../src/core/transforms';
import { NO_GROUP, type WindowState } from '../../src/core/types';

const tree = (): BookmarkNode => ({
  id: '0',
  title: '',
  children: [
    { id: '1', title: 'Bookmarks bar', children: [] },
    { id: '2', title: 'Other bookmarks', children: [] },
  ],
});

describe(':undowrite', () => {
  it('restores untitled bookmarks, bookmarklets and folders named like a domain', () => {
    const entry: JournalEntry = {
      time: 0,
      removed: [
        {
          parentId: '1',
          index: 0,
          path: ['Bookmarks bar'],
          node: {
            title: 'github.com',
            children: [
              { title: '', url: 'https://untitled.example.com/' },
              { title: 'Bookmarklet', url: 'javascript:alert(document.title)' },
              { title: 'Most visited', url: 'place:sort=8&maxResults=10' },
            ],
          },
        },
      ],
    };
    const rendered = renderBookmarks(tree(), { view: 'both' });
    const { lines } = restoreEntry(rendered.text.split('\n'), entry);
    const r = planBookmarks(rendered, lines.join('\n'), 'both');
    expect(r.ok ? r.plan.creates.map((c) => [c.title, c.url]) : r.errors).toEqual([
      ['github.com', undefined],
      ['', 'https://untitled.example.com/'],
      ['Bookmarklet', 'javascript:alert(document.title)'],
      ['Most visited', 'place:sort=8&maxResults=10'],
    ]);
  });
});

describe('folder lines', () => {
  it.each([
    ['github.com/', true],
    ['Docs/Old/', true],
    ['Work: 2024/', true],
    ['github.com/docs/', false],
    ['https://github.com/', false],
    ['localhost:3000/', false],
    ['Title\thttps://a.example/', false],
  ])('%s is a folder: %s', (text, folder) => {
    expect(isFolderText(text)).toBe(folder);
  });

  it('a bookmark folder named like a domain becomes a tab group in the tab buffer', () => {
    const { lines } = parse('/b7 docs.python.org/\n    /b8 Tutorial\thttps://docs.python.org/3/tutorial/');
    expect(lines.map((l) => l.kind)).toEqual(['header', 'tab']);
  });
});

describe('a bookmark line in the tab buffer', () => {
  it('opens the bookmark, even when its title looks like a domain', () => {
    const state: WindowState = {
      windowId: 1,
      tabs: [{ id: 1, title: 'Home', url: 'https://home.example.com/', pinned: false, active: true, groupId: NO_GROUP }],
      groups: [],
    };
    const rendered = render(state, { urls: false });
    const bookmarkUrl = (id: string) => (id === '7' ? 'https://github.com/foo/bar' : undefined);
    const r = planBuffer(state, { ...rendered, bookmarkUrl }, `${rendered.text}\n/b7 github.com`);
    expect(r.ok && r.plan.changes).toEqual([{ kind: 'open', url: 'https://github.com/foo/bar' }]);
  });
});

describe(':dedup', () => {
  it('keeps going when a line names a tab that is not in the window', () => {
    const lines = ['/9 a\thttps://a.com/', '/9 a\thttps://a.com/'];
    expect(dedupLines(lines, 0, 1, () => undefined)).toEqual({ lines: ['/9 a\thttps://a.com/'], removed: 1 });
  });
});

describe(':cleanurls', () => {
  it('keeps the encoding of the parameters that stay', () => {
    expect(cleanUrl('https://x.com/?q=a%20b&flag&next=/p/q&utm_source=z')).toBe('https://x.com/?q=a%20b&flag&next=/p/q');
    expect(cleanUrl('https://x.com/?utm_source=z#top')).toBe('https://x.com/#top');
    expect(cleanUrl('https://x.com/?q=1')).toBeUndefined();
  });
});
