import { saveNode, type JournalEntry } from '../core/bookmarks/journal';
import type { BookmarkPlan } from '../core/bookmarks/plan';
import type { BookmarkNode, NodeInfo } from '../core/bookmarks/types';

/** The `chrome.bookmarks` calls Tabspoon makes; tests pass a fake. */
export interface BookmarksApi {
  getTree(): Promise<BookmarkNode[]>;
  getChildren(id: string): Promise<BookmarkNode[]>;
  getSubTree(id: string): Promise<BookmarkNode[]>;
  create(b: { parentId: string; index?: number; title: string; url?: string }): Promise<BookmarkNode>;
  move(id: string, to: { parentId: string; index: number }): Promise<BookmarkNode>;
  update(id: string, changes: { title?: string; url?: string }): Promise<BookmarkNode>;
  remove(id: string): Promise<void>;
  removeTree(id: string): Promise<void>;
}

export const JOURNAL_KEY = 'bookmarkJournal';
export const JOURNAL_SIZE = 20;

export interface JournalStore {
  load(): Promise<JournalEntry[]>;
  save(entries: JournalEntry[]): Promise<void>;
}

export const storageJournal: JournalStore = {
  load: async () => ((await chrome.storage.local.get(JOURNAL_KEY))[JOURNAL_KEY] as JournalEntry[] | undefined) ?? [],
  save: (entries) => chrome.storage.local.set({ [JOURNAL_KEY]: entries }),
};

export async function readBookmarks(api: BookmarksApi = chrome.bookmarks as unknown as BookmarksApi): Promise<BookmarkNode> {
  const [root] = await api.getTree();
  return root!;
}

/**
 * Call `changed` on any change to the bookmarks, and `importing` when an import starts and
 * ends. Firefox has no reorder or import events.
 */
export function watchBookmarks(changed: () => void, importing: (on: boolean) => void): void {
  const b = chrome.bookmarks as Partial<typeof chrome.bookmarks>;
  for (const event of [b.onCreated, b.onRemoved, b.onChanged, b.onMoved, b.onChildrenReordered]) event?.addListener(changed);
  b.onImportBegan?.addListener(() => importing(true));
  b.onImportEnded?.addListener(() => importing(false));
}

/**
 * Apply a plan. The order loses nothing if a call fails half-way: create folders and
 * bookmarks, move everything into place, rename and change URLs, then save what is about
 * to be removed to the journal, and remove it last.
 */
export async function applyBookmarkPlan(
  p: BookmarkPlan,
  nodes: Map<string, NodeInfo>,
  api: BookmarksApi,
  journal: JournalStore,
): Promise<{ failures: string[]; shortened: boolean }> {
  const failures: string[] = [];
  /** Older journal entries were dropped to make room for this write's. */
  let shortened = false;
  const created = new Map<string, string>();
  const resolve = (ref: { id: string } | { key: string }) => ('id' in ref ? ref.id : created.get(ref.key));

  for (const c of p.creates) {
    const parentId = resolve(c.parent);
    if (parentId === undefined) {
      failures.push(`create ${c.title}: its folder was not created`);
      continue;
    }
    try {
      const node = await api.create({ parentId, title: c.title, ...(c.url !== undefined ? { url: c.url } : {}) });
      created.set(c.key, node.id);
    } catch (e) {
      failures.push(`create ${c.title || c.url}: ${message(e)}`);
    }
  }

  for (const f of p.folders) {
    const folderId = resolve(f.ref);
    if (folderId === undefined) continue;
    try {
      const current = (await api.getChildren(folderId)).map((n) => n.id);
      let i = 0;
      for (const ref of f.children) {
        const id = resolve(ref);
        if (id === undefined) continue;
        if (current[i] !== id) {
          try {
            await api.move(id, { parentId: folderId, index: i });
            const at = current.indexOf(id);
            if (at !== -1) current.splice(at, 1);
            current.splice(i, 0, id);
          } catch (e) {
            failures.push(`move ${nodes.get(id)?.title ?? id}: ${message(e)}`);
            continue;
          }
        }
        i++;
      }
    } catch (e) {
      failures.push(`read folder ${nodes.get(folderId)?.title ?? folderId}: ${message(e)}`);
    }
  }

  for (const u of p.updates) {
    try {
      await api.update(u.id, { ...(u.title !== undefined ? { title: u.title } : {}), ...(u.url !== undefined ? { url: u.url } : {}) });
    } catch (e) {
      failures.push(`update ${nodes.get(u.id)?.title ?? u.id}: ${message(e)}`);
    }
  }

  if (p.removes.length > 0) {
    const entry: JournalEntry = { time: Date.now(), removed: [] };
    const saved: string[] = [];
    for (const id of p.removes) {
      try {
        const [node] = await api.getSubTree(id);
        const info = nodes.get(id);
        entry.removed.push({ parentId: info?.parentId ?? node!.parentId ?? '', index: node!.index ?? 0, path: info?.path ?? [], node: saveNode(node!) });
        saved.push(id);
      } catch (e) {
        failures.push(`save ${nodes.get(id)?.title ?? id} before deleting: ${message(e)}; not deleted`);
      }
    }
    try {
      shortened = await saveJournal(journal, entry);
    } catch (e) {
      return { failures: [...failures, `save the undo journal: ${message(e)}; nothing deleted`], shortened };
    }
    for (const id of saved) {
      try {
        if (nodes.get(id)?.folder) await api.removeTree(id);
        else await api.remove(id);
      } catch (e) {
        failures.push(`delete ${nodes.get(id)?.title ?? id}: ${message(e)}`);
      }
    }
  }
  return { failures, shortened };
}

/**
 * Add an entry to the journal. When that fails, for example because a very large folder
 * was deleted and storage is full, try once more with only the new entry, so the journal
 * cannot block every later delete. Returns whether older entries were dropped.
 */
async function saveJournal(journal: JournalStore, entry: JournalEntry): Promise<boolean> {
  const entries = await journal.load();
  try {
    await journal.save([...entries, entry].slice(-JOURNAL_SIZE));
    return false;
  } catch (e) {
    if (entries.length === 0) throw e;
    await journal.save([entry]);
    return true;
  }
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
