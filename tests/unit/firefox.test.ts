import { describe, expect, it } from 'vitest';
import { applyBookmarkPlan } from '../../src/browser/bookmarks';
import { exportHtml } from '../../src/core/bookmarks/export';
import { restoreEntry } from '../../src/core/bookmarks/journal';
import { planBookmarks } from '../../src/core/bookmarks/plan';
import { renderBookmarks } from '../../src/core/bookmarks/render';
import { sortBookmarkLines } from '../../src/core/bookmarks/transforms';
import { findFolder, folderPaths } from '../../src/core/bookmarks/tree';
import type { BookmarkNode } from '../../src/core/bookmarks/types';
import { lineId } from '../../src/core/ids';
import { parseLine } from '../../src/core/parse';
import { FakeApi, MemoryJournal } from './fakes';

// Firefox bookmark ids are 12-character GUIDs, and folders can hold separators.
const bm = (id: string, title: string, url: string): BookmarkNode => ({ id, title, url, type: 'bookmark' });
const sep = (id: string): BookmarkNode => ({ id, title: '', type: 'separator' });
const folder = (id: string, title: string, children: BookmarkNode[]): BookmarkNode => ({ id, title, children, type: 'folder' });

function tree(): BookmarkNode {
  return folder('root________', '', [
    folder('menu________', 'Bookmarks Menu', [
      bm('aaaaaaaaaaaa', 'Zebra', 'https://zebra.example.com/'),
      bm('bbbbbbbbbbbb', 'Apple', 'https://apple.example.com/'),
      sep('sep-1_______'),
      bm('cccccccccccc', 'Mango', 'https://mango.example.com/'),
      bm('dddd-ddd_ddd', 'Banana', 'https://banana.example.com/'),
    ]),
    folder('toolbar_____', 'Bookmarks Toolbar', [folder('workworkwork', 'Work', [bm('jirajirajira', 'Jira', 'https://jira.example.com/')])]),
    folder('unfiled_____', 'Other Bookmarks', []),
  ]);
}

let guid = 0;
const newGuid = () => `new${String(guid++).padStart(9, '0')}`;
const rendered = () => renderBookmarks(tree(), { view: 'both' });
const lines = () => rendered().text.split('\n');

async function write(text: string[]) {
  const api = new FakeApi(tree(), newGuid);
  const journal = new MemoryJournal();
  const r = planBookmarks(rendered(), text.join('\n'), 'both');
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  const { failures } = await applyBookmarkPlan(r.plan, rendered().nodes, api, journal);
  return { api, journal, failures, after: renderBookmarks(api.root, { view: 'both' }).text, plan: r.plan };
}

describe('Firefox bookmark ids', () => {
  it('render and parse as hidden prefixes', () => {
    expect(lines()).toEqual([
      '/bmenu________ Bookmarks Menu/',
      '    /baaaaaaaaaaaa Zebra\thttps://zebra.example.com/',
      '    /bbbbbbbbbbbbb Apple\thttps://apple.example.com/',
      '    /bsep-1_______ ---',
      '    /bcccccccccccc Mango\thttps://mango.example.com/',
      '    /bdddd-ddd_ddd Banana\thttps://banana.example.com/',
      '/btoolbar_____ Bookmarks Toolbar/',
      '    /bworkworkwork Work/',
      '        /bjirajirajira Jira\thttps://jira.example.com/',
      '/bunfiled_____ Other Bookmarks/',
    ]);
    expect(lineId('    /bdddd-ddd_ddd Banana')?.id).toEqual({ kind: 'bookmark', id: 'dddd-ddd_ddd' });
    expect(lineId('/b123 Chrome')?.id).toEqual({ kind: 'bookmark', id: '123' });
    // Only digits or exactly 12 characters count as an id, so typed text is left alone.
    expect(lineId('/bin/ls docs')).toBeUndefined();
    expect(lineId('/bar baz')).toBeUndefined();
  });

  it('round-trip with no changes', () => {
    const r = planBookmarks(rendered(), rendered().text, 'both');
    expect(r.ok && r.plan.changes).toEqual([]);
  });

  it('write moves, renames and creates against the Firefox tree', async () => {
    const l = lines();
    l[1] = '    /baaaaaaaaaaaa Zebra crossing\thttps://zebra.example.com/';
    const moved = [l[0]!, l[2]!, l[1]!, ...l.slice(3, 8), '        ' + l[4]!.trimStart(), l[8]!, l[9]!, '    New\thttps://new.example.com/'];
    moved.splice(4, 1);
    const { after, failures } = await write(moved);
    expect(failures).toEqual([]);
    const plain = (t: string) => t.split('\n').map((x) => x.replace(/\/b\S+ /, ''));
    expect(plain(after)).toEqual(plain(moved.join('\n')));
  });

  it('a bookmark line put into the tab buffer opens a tab', () => {
    const l = parseLine('/bdddd-ddd_ddd Banana\thttps://banana.example.com/', 0);
    expect(l).toMatchObject({ kind: 'tab', bookmarkId: 'dddd-ddd_ddd', url: 'https://banana.example.com/' });
  });

  it(':undowrite finds the old folder by its GUID', async () => {
    const { journal } = await write(lines().filter((x) => !x.includes('jirajirajira')));
    const { lines: restored } = restoreEntry(lines().filter((x) => !x.includes('jirajirajira')), journal.entries[0]!);
    expect(restored.slice(7, 9)).toEqual(['    /bworkworkwork Work/', '        Jira\thttps://jira.example.com/']);
  });

  it(':export marks the toolbar', () => {
    expect(exportHtml(tree().children!)).toContain('<H3 PERSONAL_TOOLBAR_FOLDER="true">Bookmarks Toolbar</H3>');
  });
});

describe('Firefox separators', () => {
  it('are not folders for :e bookmarks/ completion', () => {
    expect(folderPaths(tree())).toEqual(['Bookmarks Menu', 'Bookmarks Toolbar', 'Bookmarks Toolbar/Work', 'Other Bookmarks']);
    expect(findFolder(tree(), '')).toBeUndefined();
  });

  it('cannot be edited or copied, but can be moved and deleted', async () => {
    const edited = lines();
    edited[3] = '    /bsep-1_______ --- x';
    const r1 = planBookmarks(rendered(), edited.join('\n'), 'both');
    expect(r1.ok ? [] : r1.errors.map((e) => e.message)).toEqual(['Separators cannot be edited, only moved or deleted']);

    const copied = lines();
    copied.splice(4, 0, copied[3]!);
    const r2 = planBookmarks(rendered(), copied.join('\n'), 'both');
    expect(r2.ok ? [] : r2.errors.map((e) => e.message)).toEqual(['A separator cannot be copied; move the line instead']);

    const moved = lines();
    moved.splice(3, 1);
    moved.splice(1, 0, '    /bsep-1_______ ---');
    expect((await write(moved)).after.split('\n')[1]).toBe('    /bsep-1_______ ---');

    const { plan, journal, api } = await write(lines().filter((x) => !x.includes('sep-1')));
    expect(plan.changes).toEqual([{ section: 'Delete', text: '− separator in Bookmarks Menu' }]);
    expect(plan.warnings).toEqual([]);
    expect(api.calls).toEqual(['remove ']);
    // Not restored: the buffer has no way to create a separator.
    expect(restoreEntry(lines(), journal.entries[0]!).restored).toBe(0);
  });

  it(':sort keeps them in place and sorts each section on its own', () => {
    const l = lines();
    const sorted = sortBookmarkLines(l, 0, l.length - 1, { key: 'title', reverse: false }, rendered().nodes, 'both');
    expect(sorted.slice(1, 6).map((x) => x.trim().replace(/\t.*/, ''))).toEqual([
      '/bbbbbbbbbbbbb Apple',
      '/baaaaaaaaaaaa Zebra',
      '/bsep-1_______ ---',
      '/bdddd-ddd_ddd Banana',
      '/bcccccccccccc Mango',
    ]);
  });
});
