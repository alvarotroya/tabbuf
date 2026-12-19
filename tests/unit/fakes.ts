import type { BookmarksApi, JournalStore } from '../../src/browser/bookmarks';
import type { TabsApi } from '../../src/browser/tabsApi';
import { NO_GROUP, type WindowState } from '../../src/core/types';
import type { JournalEntry } from '../../src/core/bookmarks/journal';
import type { BookmarkNode } from '../../src/core/bookmarks/types';

/** An in-memory chrome.bookmarks with Chrome's rules for the root and managed nodes. */
export class FakeApi implements BookmarksApi {
  next = 100;
  calls: string[] = [];
  constructor(
    public root: BookmarkNode,
    private newId: () => string = () => String(this.next++),
  ) {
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
    if (n.parentId === this.root.id || n.id === this.root.id) throw new Error("Can't modify the root bookmark folders.");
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
    if (p.unmodifiable || p.id === this.root.id) throw new Error("Can't modify the root bookmark folders.");
    const n: BookmarkNode = { id: this.newId(), title: b.title, ...(b.url ? { url: b.url } : { children: [] }) };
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

export class MemoryJournal implements JournalStore {
  entries: JournalEntry[] = [];
  async load() {
    return this.entries;
  }
  async save(e: JournalEntry[]) {
    this.entries = e;
  }
}

interface FakeTab {
  id: number;
  groupId: number;
  pinned: boolean;
  active: boolean;
  title: string;
  url: string;
}

/**
 * An in-memory browser window with Chrome's rules for `chrome.tabs` and `chrome.tabGroups`:
 * pinned tabs come first, a group's tabs stay next to each other, and a move's index is the
 * final position. Calls are counted in `calls`.
 */
export class FakeWindow implements TabsApi {
  tabs: FakeTab[];
  groupInfo = new Map<number, { title: string; color: string; collapsed: boolean }>();
  calls: string[] = [];
  private nextTab = 1000;
  private nextGroup = 900;

  constructor(
    state: WindowState,
    readonly windowId = state.windowId,
  ) {
    this.tabs = state.tabs.map((t) => ({ id: t.id, groupId: t.groupId, pinned: t.pinned, active: t.active, title: t.title, url: t.url }));
    for (const g of state.groups) this.groupInfo.set(g.id, { title: g.title, color: g.color, collapsed: g.collapsed });
  }

  private at(id: number): number {
    const i = this.tabs.findIndex((t) => t.id === id);
    if (i === -1) throw new Error(`No tab with id: ${id}.`);
    return i;
  }
  private dropEmptyGroups() {
    for (const id of this.groupInfo.keys()) if (!this.tabs.some((t) => t.groupId === id)) this.groupInfo.delete(id);
  }
  private lastOfGroup(groupId: number): number {
    return this.tabs.findLastIndex((t) => t.groupId === groupId);
  }

  async query(windowId: number) {
    return windowId === this.windowId ? this.tabs.map((t, index) => ({ ...t, index, windowId })) : [];
  }
  async create(p: { windowId: number; url: string; active: boolean }) {
    const tab = { id: this.nextTab++, groupId: NO_GROUP, pinned: false, active: false, title: p.url, url: p.url };
    this.tabs.push(tab);
    this.calls.push('create');
    return { id: tab.id };
  }
  async duplicate(tabId: number) {
    const i = this.at(tabId);
    const tab = { ...this.tabs[i]!, id: this.nextTab++, active: false };
    this.tabs.splice(i + 1, 0, tab);
    this.calls.push('duplicate');
    return { id: tab.id };
  }
  async remove(tabIds: number | number[]) {
    const ids = Array.isArray(tabIds) ? tabIds : [tabIds];
    for (const id of ids) this.at(id);
    this.tabs = this.tabs.filter((t) => !ids.includes(t.id));
    this.dropEmptyGroups();
    this.calls.push('remove');
  }
  async update(tabId: number, p: { url?: string; active?: boolean }) {
    const tab = this.tabs[this.at(tabId)]!;
    if (p.url !== undefined) tab.url = p.url;
    if (p.active) for (const t of this.tabs) t.active = t === tab;
    this.calls.push('update');
    return tab;
  }
  async move(tabId: number, p: { index: number }) {
    const tab = this.tabs.splice(this.at(tabId), 1)[0]!;
    const pinned = this.tabs.filter((t) => t.pinned).length;
    let index = p.index === -1 ? this.tabs.length : p.index;
    // Pinned tabs stay in front of the others.
    index = tab.pinned ? Math.min(index, pinned) : Math.max(index, pinned);
    index = Math.min(index, this.tabs.length);
    this.tabs.splice(index, 0, tab);
    // Inside another group's tabs it joins that group; next to its own group it stays; else it leaves.
    const left = this.tabs[index - 1];
    const right = this.tabs[index + 1];
    if (left && right && left.groupId === right.groupId && left.groupId !== NO_GROUP) tab.groupId = left.groupId;
    else if (tab.groupId !== NO_GROUP && left?.groupId !== tab.groupId && right?.groupId !== tab.groupId) tab.groupId = NO_GROUP;
    this.dropEmptyGroups();
    this.calls.push('move');
    return tab;
  }
  async group(o: { groupId?: number; tabIds: number[]; createProperties?: { windowId: number } }) {
    const tabs = o.tabIds.map((id) => this.tabs[this.at(id)]!);
    if (tabs.some((t) => t.pinned)) throw new Error('Cannot group pinned tabs.');
    if (o.groupId !== undefined && !this.groupInfo.has(o.groupId)) throw new Error(`No group with id: ${o.groupId}.`);
    const groupId = o.groupId ?? this.nextGroup++;
    if (o.groupId === undefined) this.groupInfo.set(groupId, { title: '', color: 'grey', collapsed: false });
    // A new group forms where its first tab is; an existing one takes the tabs at its end.
    const anchor = o.groupId === undefined ? tabs[0]! : this.tabs[this.lastOfGroup(groupId)]!;
    const following = this.tabs.slice(this.tabs.indexOf(anchor) + 1).find((t) => !tabs.includes(t));
    this.tabs = this.tabs.filter((t) => !tabs.includes(t));
    let at = following ? this.tabs.indexOf(following) : this.tabs.length;
    // Never inside another group: after it.
    const left = this.tabs[at - 1];
    if (left && left.groupId !== NO_GROUP && left.groupId !== groupId && this.tabs[at]?.groupId === left.groupId) {
      at = this.lastOfGroup(left.groupId) + 1;
    }
    for (const t of tabs) t.groupId = groupId;
    this.tabs.splice(at, 0, ...tabs);
    this.dropEmptyGroups();
    this.calls.push('group');
    return groupId;
  }
  async ungroup(tabIds: number[]) {
    for (const id of tabIds) {
      const i = this.at(id);
      const tab = this.tabs[i]!;
      const old = tab.groupId;
      tab.groupId = NO_GROUP;
      // A tab from the middle of a group moves out after it.
      if (old !== NO_GROUP && this.tabs[i + 1]?.groupId === old && this.tabs[i - 1]?.groupId === old) {
        this.tabs.splice(i, 1);
        this.tabs.splice(this.lastOfGroup(old) + 1, 0, tab);
      }
    }
    this.dropEmptyGroups();
    this.calls.push('ungroup');
  }
  async groups(windowId: number) {
    return windowId === this.windowId ? [...this.groupInfo].map(([id, g]) => ({ id, windowId, ...g })) : [];
  }
  async getGroup(groupId: number) {
    const g = this.groupInfo.get(groupId);
    if (!g) throw new Error(`No group with id: ${groupId}.`);
    return { id: groupId, windowId: this.windowId, ...g };
  }
  async updateGroup(groupId: number, p: { title?: string; color?: string; collapsed?: boolean }) {
    const g = this.groupInfo.get(groupId);
    if (!g) throw new Error(`No group with id: ${groupId}.`);
    Object.assign(g, p);
    this.calls.push('updateGroup');
    return g;
  }
}
