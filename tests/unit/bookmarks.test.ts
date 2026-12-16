import { describe, expect, it } from 'vitest';
import { applyBookmarkPlan, type BookmarksApi, type JournalStore } from '../../src/browser/bookmarks';
import { cleanUrl, duplicateKey } from '../../src/core/transforms';
import { exportHtml } from '../../src/core/bookmarks/export';
import { restoreEntry, type JournalEntry } from '../../src/core/bookmarks/journal';
import { planBookmarks } from '../../src/core/bookmarks/plan';
import { renderBookmarks } from '../../src/core/bookmarks/render';
import { cleanBookmarkUrls, dedupBookmarkLines, sortBookmarkLines } from '../../src/core/bookmarks/transforms';
import { findFolder } from '../../src/core/bookmarks/tree';
import type { BookmarkNode } from '../../src/core/bookmarks/types';

/** An in-memory chrome.bookmarks with Chrome's rules for the root and managed nodes. */
class FakeApi implements BookmarksApi {
  next = 100;
  calls: string[] = [];
  constructor(public root: BookmarkNode) {
    this.index(root);
  }
  private index(n: BookmarkNode) {
    n.children?.forEach((c, i) => {
      c.parentId = n.id;
      c.index = i;
      this.index(c);
    });
  }
  private find(id: string, n: BookmarkNode = this.root): BookmarkNode | undefined {
    if (n.id === id) return n;
    for (const c of n.children ?? []) {
      const f = this.find(id, c);
      if (f) return f;
    }
    return undefined;
  }
  private check(n: BookmarkNode) {
    if (n.parentId === '0' || n.id === '0') throw new Error("Can't modify the root bookmark folders.");
    if (n.unmodifiable) throw new Error("Can't modify managed bookmarks.");
  }
  private detach(n: BookmarkNode) {
    const p = this.find(n.parentId!)!;
    p.children!.splice(p.children!.indexOf(n), 1);
    this.index(p);
  }
  async getTree() {
    return [structuredClone(this.root)];
  }
  async getChildren(id: string) {
    return structuredClone(this.find(id)!.children ?? []);
  }
  async getSubTree(id: string) {
    return [structuredClone(this.find(id)!)];
  }
  async create(b: { parentId: string; index?: number; title: string; url?: string }) {
    const p = this.find(b.parentId)!;
    if (p.unmodifiable || p.id === '0') throw new Error("Can't modify the root bookmark folders.");
    const n: BookmarkNode = { id: String(this.next++), title: b.title, ...(b.url ? { url: b.url } : { children: [] }) };
    p.children!.splice(b.index ?? p.children!.length, 0, n);
    this.index(p);
    this.calls.push(`create ${b.title}`);
    return structuredClone(n);
  }
  async move(id: string, to: { parentId: string; index: number }) {
    const n = this.find(id)!;
    this.check(n);
    let index = to.index;
    // Chrome: within the same folder, an index past the old position counts before removal.
    if (n.parentId === to.parentId && index > n.index!) index--;
    this.detach(n);
    const p = this.find(to.parentId)!;
    p.children!.splice(index, 0, n);
    this.index(p);
    this.calls.push(`move ${n.title}`);
    return structuredClone(n);
  }
  async update(id: string, c: { title?: string; url?: string }) {
    const n = this.find(id)!;
    this.check(n);
    Object.assign(n, c);
    this.calls.push(`update ${n.title}`);
    return structuredClone(n);
  }
  async remove(id: string) {
    const n = this.find(id)!;
    this.check(n);
    if (n.children?.length) throw new Error("Can't remove non-empty folder (use recursive to force).");
    this.detach(n);
    this.calls.push(`remove ${n.title}`);
  }
  async removeTree(id: string) {
    const n = this.find(id)!;
    this.check(n);
    this.detach(n);
    this.calls.push(`removeTree ${n.title}`);
  }
}

class MemoryJournal implements JournalStore {
  entries: JournalEntry[] = [];
  async load() {
    return this.entries;
  }
  async save(e: JournalEntry[]) {
    this.entries = e;
  }
}

const bm = (id: string, title: string, url: string): BookmarkNode => ({ id, title, url });
const folder = (id: string, title: string, children: BookmarkNode[], extra: Partial<BookmarkNode> = {}): BookmarkNode => ({
  id,
  title,
  children,
  ...extra,
});

function tree(): BookmarkNode {
  return folder('0', '', [
    folder('1', 'Bookmarks bar', [
      folder('10', 'Work', [bm('11', 'Jira', 'https://jira.example.com/'), bm('12', 'CI', 'https://ci.example.com/')]),
      folder('20', 'Reading', [bm('21', 'Vim tips', 'https://vim.example.org/')]),
      bm('30', 'Weather', 'https://weather.example.com/'),
    ]),
    folder('2', 'Other bookmarks', [folder('40', 'Trips', [bm('41', 'Rome', 'https://rome.example.com/'), bm('42', 'Oslo', 'https://oslo.example.com/')])]),
    folder('3', 'Managed', [bm('50', 'Intranet', 'https://intranet.example.com/')], { unmodifiable: 'managed' }),
  ]);
}

const rendered = () => renderBookmarks(tree(), { view: 'both' });
const lines = () => rendered().text.split('\n');
const plan = (text: string[], view: 'both' | 'titles' | 'urls' = 'both', tabs?: Parameters<typeof planBookmarks>[3]) =>
  planBookmarks(rendered(), text.join('\n'), view, tabs);
const changes = (text: string[]) => {
  const r = plan(text);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.plan.changes.map((c) => `${c.section}: ${c.text}`);
};
const errors = (text: string[]) => {
  const r = plan(text);
  return r.ok ? [] : r.errors.map((e) => `${e.line}: ${e.message}`);
};
/** Buffer text without ids, to compare a buffer with the tree after writing it. */
const plain = (text: string) => text.split('\n').map((l) => l.replace(/\/[bg]?\d+ /, '')).join('\n');

async function write(text: string[]) {
  const api = new FakeApi(tree());
  const journal = new MemoryJournal();
  const r = plan(text);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  const { failures } = await applyBookmarkPlan(r.plan, rendered().nodes, api, journal);
  return { api, journal, failures, after: renderBookmarks(api.root, { view: 'both' }).text };
}

describe('bookmark buffer', () => {
  it('renders folders ending in / and bookmarks like tab lines, indented by depth', () => {
    expect(lines().slice(0, 5)).toEqual([
      '/b1 Bookmarks bar/',
      '    /b10 Work/',
      '        /b11 Jira\thttps://jira.example.com/',
      '        /b12 CI\thttps://ci.example.com/',
      '    /b20 Reading/',
    ]);
    expect(rendered().nodes.get('50')).toMatchObject({ managed: true, depth: 1 });
    expect(rendered().nodes.get('40')).toMatchObject({ count: 2, path: ['Other bookmarks'] });
  });

  it('labels account and device bookmark bars that share a name', () => {
    const t = folder('0', '', [folder('1', 'Bookmarks bar', [], { syncing: true }), folder('5', 'Bookmarks bar', [], { syncing: false })]);
    expect(renderBookmarks(t, { view: 'both' }).text).toBe('/b1 Bookmarks bar (account)/\n/b5 Bookmarks bar (this device)/');
  });

  it('renders a subtree for :e bookmarks/Work', () => {
    const work = findFolder(tree(), 'work')!;
    expect(work.id).toBe('10');
    expect(findFolder(tree(), 'Bookmarks bar/Work')!.id).toBe('10');
    expect(renderBookmarks(tree(), { view: 'titles', rootId: '10' }).text).toBe('/b10 Work/\n    /b11 Jira\n    /b12 CI');
  });

  it('round-trips with no changes in every view', () => {
    for (const view of ['both', 'titles', 'urls'] as const) {
      const r = planBookmarks(rendered(), renderBookmarks(tree(), { view }).text, view);
      expect(r.ok && r.plan).toMatchObject({ creates: [], folders: [], updates: [], removes: [], changes: [] });
    }
  });

  it('renames bookmarks and folders and changes URLs', () => {
    const l = lines();
    l[4] = '    /b20 To read/';
    l[2] = l[2]!.replace('Jira', 'Jira board').replace('jira.example.com/', 'jira.example.com/board');
    expect(changes(l)).toEqual([
      'Rename: ~ Jira → Jira board',
      'Change URL: ~ Jira board: https://jira.example.com/ → https://jira.example.com/board',
      'Rename: ~ folder Reading → To read',
    ]);
  });

  it('reads URL-only lines in the URL view', () => {
    const urls = renderBookmarks(tree(), { view: 'urls' }).text.split('\n');
    expect(urls[2]).toBe('        /b11 https://jira.example.com/');
    urls[2] = '        /b11 https://jira.example.org/';
    const r = plan(urls, 'urls');
    expect(r.ok && r.plan.updates).toEqual([{ id: '11', url: 'https://jira.example.org/' }]);
    urls[2] = '        /b11 nope';
    expect(plan(urls, 'urls')).toMatchObject({ ok: false, errors: [{ line: 2, message: '"nope" is not a URL' }] });
  });

  it('creates bookmarks and folders from new lines', () => {
    const l = lines();
    l.splice(7, 0, '    News/', '        Hacker News\thttps://news.ycombinator.com/', '        lobste.rs');
    expect(changes(l)).toEqual(['Create: + News/ → Bookmarks bar', 'Create: + Hacker News → Bookmarks bar/News', 'Create: + https://lobste.rs/ → Bookmarks bar/News']);
  });

  it('moves a line into the folder above with >> and reorders', () => {
    const l = lines();
    l[6] = '        /b30 Weather\thttps://weather.example.com/';
    expect(changes(l)).toEqual(['Move: → Weather: Bookmarks bar → Bookmarks bar/Reading']);
    const swap = lines();
    [swap[2], swap[3]] = [swap[3]!, swap[2]!];
    expect(changes(swap)).toEqual(['Move: ↕ reorder in Bookmarks bar/Work']);
  });

  it('deletes bookmarks and whole folders, with counts', () => {
    const l = lines().filter((x) => !/\/b(40|41|42|12) /.test(x));
    expect(changes(l)).toEqual(['Delete: − Bookmarks bar/Work/CI', 'Delete: − Other bookmarks/Trips/ (2 bookmarks)']);
  });

  it('refuses a deleted folder line whose contents would fall into the folder above', () => {
    const l = lines().filter((x) => !/\/b20 /.test(x));
    expect(errors(l)).toEqual([expect.stringMatching(/^4: The folder Reading\/ was deleted/)]);
    // Unindenting the contents first keeps them, in the parent folder.
    const kept = lines()
      .filter((x) => !/\/b20 /.test(x))
      .map((x) => (x.includes('/b21 ') ? x.slice(4) : x));
    expect(changes(kept)).toEqual(['Move: → Vim tips: Bookmarks bar/Reading → Bookmarks bar', 'Delete: − Bookmarks bar/Reading/ (0 bookmarks)']);
  });

  // `cw` on a folder name left a bare `/`, which was saved as a folder without a name.
  it('refuses a folder line without a name, existing or new', () => {
    const renamed = lines().map((x) => x.replace('/b20 Reading/', '/b20 /'));
    expect(errors(renamed)).toEqual(['4: A folder needs a name before the /']);
    const added = [...lines().slice(0, 2), '    /', ...lines().slice(2)];
    expect(errors(added)).toEqual(['2: A folder needs a name before the /']);
  });

  // The specific message used to appear only when the contents landed in an earlier sibling folder.
  it('explains a deleted open folder line when its contents follow a top folder', () => {
    // Work/ follows the top folder directly: its contents end up two levels under it.
    expect(errors(lines().filter((x) => !/\/b10 /.test(x)))).toEqual([expect.stringMatching(/^1: The folder Work\/ was deleted/)]);
  });

  it('explains a deleted open folder line when its contents follow a bookmark', () => {
    // Docs/ follows a bookmark at its own depth: its contents end up indented under that bookmark.
    const t = folder('0', '', [
      folder('1', 'Bookmarks bar', [
        folder('10', 'Work', [bm('11', 'Jira', 'https://jira.example.com/'), folder('13', 'Docs', [bm('14', 'Spec', 'https://spec.example.com/')])]),
      ]),
      folder('2', 'Other bookmarks', []),
    ]);
    const r = renderBookmarks(t, { view: 'both' });
    const text = r.text.split('\n').filter((x) => !/\/b13 /.test(x));
    const out = planBookmarks(r, text.join('\n'), 'both');
    expect(out.ok ? [] : out.errors.map((e) => `${e.line}: ${e.message}`)).toEqual([expect.stringMatching(/^3: The folder Docs\/ was deleted/)]);
  });

  it('refuses changes to the top folders and lines outside them', () => {
    const l = lines();
    l[0] = '/b1 Toolbar/';
    expect(errors(l)).toEqual(['0: The top folders cannot be renamed, moved or deleted']);
    expect(errors(['New/', ...lines()])[0]).toMatch(/^0: The top folders/);
    expect(errors(lines().filter((x) => !x.startsWith('/b2 ')))).toContainEqual(expect.stringMatching(/Other bookmarks was deleted/));
    expect(errors(lines().map((x) => (x.includes('/b30 ') ? x.trimStart() : x)))[0]).toMatch(/^6: The top folders/);
  });

  it('refuses edits to managed bookmarks', () => {
    const l = lines();
    const at = l.findIndex((x) => x.includes('/b50 '));
    expect(errors(l.map((x, i) => (i === at ? x.replace('Intranet', 'X') : x)))).toEqual([`${at}: Managed bookmarks are read-only (set by an administrator)`]);
    expect(errors([...l, '    https://x.com/'])[0]).toMatch(/Managed/);
    expect(errors(l.filter((_, i) => i !== at))[0]).toMatch(/Intranet: Managed/);
  });

  it('refuses lines indented under a bookmark or by an odd amount', () => {
    const l = lines();
    l.splice(8, 0, '        https://x.com/');
    expect(errors(l)).toEqual([expect.stringMatching(/^8: Indented under a bookmark/)]);
    expect(errors([...lines().slice(0, 2), '      https://x.com/', ...lines().slice(2)])).toEqual(['2: Indent by 4 spaces per level']);
  });

  it('turns tab lines and tab groups put here into bookmarks and folders', () => {
    const tabs = (id: number) => (id === 7 ? { title: 'Hacker News', url: 'https://news.ycombinator.com/' } : undefined);
    const l = lines();
    l.splice(7, 0, '    /g3 ## Research (blue)', '        /7 Hacker News', '        /8 Docs\thttps://docs.example.com/');
    const r = plan(l, 'both', tabs);
    expect(r.ok && r.plan.creates.map((c) => [c.title, c.url ?? '/'])).toEqual([
      ['Research', '/'],
      ['Hacker News', 'https://news.ycombinator.com/'],
      ['Docs', 'https://docs.example.com/'],
    ]);
  });

  it('copies a line put twice', () => {
    const l = lines();
    l.splice(3, 0, l[2]!);
    expect(changes(l)).toEqual(['Create: + Jira → Bookmarks bar/Work']);
  });
});

describe('writing bookmarks', () => {
  it('leaves the tree as the buffer shows it, for every kind of edit at once', async () => {
    const l = lines();
    l[4] = '    /b20 To read/'; // rename a folder
    l[2] = l[2]!.replace('jira.example.com/', 'jira.example.com/board'); // change a URL
    l[6] = '        /b30 Weather\thttps://weather.example.com/'; // move into To read
    [l[2], l[3]] = [l[3]!, l[2]!]; // reorder
    const edited = l.filter((x) => !/\/b(40|41|42) /.test(x)); // delete a folder
    edited.splice(1, 0, '    New/', '        Hacker News\thttps://news.ycombinator.com/'); // create
    const { after, failures } = await write(edited);
    expect(failures).toEqual([]);
    expect(plain(after)).toBe(plain(edited.join('\n')));
  });

  it('moves bookmarks backwards and forwards within and across folders', async () => {
    const l = lines();
    const moved = [l[0]!, l[1]!, l[3]!, l[2]!, l[4]!, '        ' + l[6]!.trimStart(), l[5]!, ...l.slice(7)];
    const { after, failures } = await write(moved);
    expect(failures).toEqual([]);
    expect(plain(after)).toBe(plain(moved.join('\n')));
  });

  it('removes last, after saving what it removes to the journal', async () => {
    const l = lines().filter((x) => !/\/b(40|41|42|12) /.test(x));
    l.splice(1, 0, '    New/');
    const { api, journal } = await write(l);
    expect(api.calls).toEqual(['create New', 'move New', 'remove CI', 'removeTree Trips']);
    expect(journal.entries).toHaveLength(1);
    expect(journal.entries[0]!.removed.map((r) => [r.parentId, r.path.join('/'), r.node.title])).toEqual([
      ['10', 'Bookmarks bar/Work', 'CI'],
      ['2', 'Other bookmarks', 'Trips'],
    ]);
    expect(journal.entries[0]!.removed[1]!.node.children).toEqual([
      { title: 'Rome', url: 'https://rome.example.com/' },
      { title: 'Oslo', url: 'https://oslo.example.com/' },
    ]);
  });

  it(':undowrite puts removed bookmarks back as new lines that :w recreates', async () => {
    const l = lines().filter((x) => !/\/b(40|41|42) /.test(x));
    const { api, journal } = await write(l);
    const now = renderBookmarks(api.root, { view: 'both' }).text.split('\n');
    const restored = restoreEntry(now, journal.entries[0]!);
    expect(restored.restored).toBe(2);
    const at = restored.lines.indexOf('    Trips/');
    expect(restored.lines.slice(at - 1, at + 3)).toEqual(['/b2 Other bookmarks/', '    Trips/', '        Rome\thttps://rome.example.com/', '        Oslo\thttps://oslo.example.com/']);
    const r = planBookmarks(renderBookmarks(api.root, { view: 'both' }), restored.lines.join('\n'), 'both');
    await applyBookmarkPlan(r.ok ? r.plan : (undefined as never), new Map(), api, new MemoryJournal());
    expect(plain(renderBookmarks(api.root, { view: 'both' }).text)).toBe(plain(lines().join('\n')));
  });

  it('keeps only the last 20 journal entries', async () => {
    const journal = new MemoryJournal();
    journal.entries = Array.from({ length: 20 }, (_, i) => ({ time: i, removed: [] }));
    const api = new FakeApi(tree());
    const r = plan(lines().filter((x) => !x.includes('/b30 ')));
    await applyBookmarkPlan(r.ok ? r.plan : (undefined as never), rendered().nodes, api, journal);
    expect(journal.entries).toHaveLength(20);
    expect(journal.entries[0]!.time).toBe(1);
  });

  it('reports failed calls and continues', async () => {
    const api = new FakeApi(tree());
    api.update = async () => {
      throw new Error('boom');
    };
    const l = lines();
    l[2] = l[2]!.replace('Jira', 'J');
    const r = plan(l);
    const { failures } = await applyBookmarkPlan(r.ok ? r.plan : (undefined as never), rendered().nodes, api, new MemoryJournal());
    expect(failures).toEqual(['update Jira: boom']);
  });
});

describe(':export', () => {
  it('writes the standard bookmarks HTML file', () => {
    const html = exportHtml(tree().children!.slice(0, 1));
    expect(html).toContain('<!DOCTYPE NETSCAPE-Bookmark-file-1>');
    expect(html).toContain('<DT><H3>Work</H3>');
    expect(html).toContain('<DT><A HREF="https://jira.example.com/">Jira</A>');
    expect(exportHtml([bm('1', 'a<b', 'https://x.com/?a=1&b=2')])).toContain('HREF="https://x.com/?a=1&amp;b=2">a&lt;b</A>');
  });

  it('marks the bookmarks bar so that browsers import it as their bar', () => {
    expect(exportHtml(tree().children!)).toContain('<DT><H3 PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>');
    expect(exportHtml(tree().children!)).toContain('<DT><H3>Other bookmarks</H3>');
    const typed = folder('7', 'Bar', [], { folderType: 'bookmarks-bar' });
    expect(exportHtml([typed, folder('1', 'Other', [], { folderType: 'other' })])).toMatch(/H3 PERSONAL_TOOLBAR_FOLDER="true">Bar<[^]*<H3>Other</);
  });
});

describe('bookmark rewrites', () => {
  it(':sort sorts siblings with their contents, folders first, never the top folders', () => {
    const sorted = sortBookmarkLines(lines(), 0, 99, { key: 'title', reverse: false }, rendered().nodes, 'both');
    expect(sorted.slice(0, 7).map((l) => l.trim().replace(/\t.*/, ''))).toEqual([
      '/b1 Bookmarks bar/',
      '/b20 Reading/',
      '/b21 Vim tips',
      '/b10 Work/',
      '/b12 CI',
      '/b11 Jira',
      '/b30 Weather',
    ]);
    expect(sorted.filter((l) => /^\/b\d/.test(l))).toEqual(lines().filter((l) => /^\/b\d/.test(l)));
    const r = plan(sorted);
    expect(r.ok && r.plan.removes).toEqual([]);
  });

  it(':sort with a range sorts only those siblings', () => {
    const work = lines();
    const out = sortBookmarkLines(work, 2, 3, { key: 'title', reverse: false }, rendered().nodes, 'both');
    expect(out.slice(2, 4).map((l) => l.trim().slice(0, 8))).toEqual(['/b12 CI\t', '/b11 Jir']);
    expect(out.slice(4)).toEqual(work.slice(4));
  });

  it(':dedup keeps the first copy of a URL and skips managed bookmarks', () => {
    const l = [...lines()];
    l.splice(6, 0, '    /b31 Jira again\thttps://jira.example.com/#top');
    const r = dedupBookmarkLines(l, 0, l.length - 1, rendered().nodes, 'both', duplicateKey);
    expect(r.removed).toBe(1);
    expect(r.lines).toEqual(lines());
  });

  it(':cleanurls writes the cleaned URL in every view', () => {
    const t = renderBookmarks(
      folder('0', '', [folder('1', 'Bar', [bm('5', 'Soup', 'https://x.com/soup?utm_source=n&id=2')])]),
      { view: 'titles' },
    );
    const titles = cleanBookmarkUrls(t.text.split('\n'), 0, 9, t.nodes, 'titles', cleanUrl);
    expect(titles.lines[1]).toBe('    /b5 Soup\thttps://x.com/soup?id=2');
    const urls = cleanBookmarkUrls(['/b1 Bar/', '    /b5 https://x.com/soup?utm_source=n&id=2'], 0, 9, t.nodes, 'urls', cleanUrl);
    expect(urls.lines[1]).toBe('    /b5 https://x.com/soup?id=2');
    expect(urls.changed).toBe(1);
  });
});
