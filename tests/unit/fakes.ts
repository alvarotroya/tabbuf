import type { BookmarksApi, JournalStore } from '../../src/browser/bookmarks';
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
