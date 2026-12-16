import { bookmarkIdOf } from '../ids';
import { normalizeBookmarkUrl, normalizeUrl } from '../parse';
import type { View } from '../render';
import type { LineError } from '../types';
import { NAMELESS_FOLDER, folderName, isNewFolder, parseBookmarkLine, readBookmarkLine, splitFields, type BookmarkLine } from './parse';
import type { NodeInfo, RenderedBookmarks, TabLookup } from './types';

type Ref = { id: string } | { key: string };

export interface BookmarkCreate {
  key: string;
  parent: Ref;
  title: string;
  url?: string;
  line: number;
}

export interface BookmarkPlan {
  creates: BookmarkCreate[];
  /** Every folder in the buffer with its children in order. Parents come before children. */
  folders: { ref: Ref; children: Ref[] }[];
  updates: { id: string; title?: string; url?: string }[];
  /** Ids to remove; folders are removed with their contents. None is inside another. */
  removes: string[];
  changes: { section: BookmarkSection; text: string }[];
  warnings: string[];
}

export type BookmarkSection = 'Create' | 'Move' | 'Rename' | 'Change URL' | 'Delete';

export type BookmarkPlanResult = { ok: true; plan: BookmarkPlan } | { ok: false; errors: LineError[] };

const TOP_ERROR = 'The top folders cannot be renamed, moved or deleted';
const MANAGED_ERROR = 'Managed bookmarks are read-only (set by an administrator)';

function deletedFolderMessage(title: string): string {
  return `The folder ${title}/ was deleted but this line was in it. Delete its contents too, or unindent them (<<) to keep them`;
}

/** Title and URL of a new line, a tab line, or a copy; undefined URL means a folder. */
function newFields(
  l: Extract<BookmarkLine, { kind: 'node' }>,
  base: RenderedBookmarks,
  tabs: TabLookup | undefined,
): { title: string; url?: string } | LineError {
  if (l.groupId !== undefined) {
    const m = /^##\s*(.*?)\s*(?:\(([^()]*)\))?$/.exec(l.text);
    return { title: m ? (m[1] ?? '') : l.text };
  }
  if (l.id !== undefined) {
    const info = base.nodes.get(l.id)!;
    if (info.separator) return { line: l.line, message: 'A separator cannot be copied; move the line instead' };
    if (info.folder) return folderName(l.text) || !info.title ? { title: folderName(l.text) } : { line: l.line, message: NAMELESS_FOLDER };
    const f = splitFields(l.text);
    if (f.url !== undefined) return { title: f.title, url: f.url };
    if (normalizeUrl(f.title) && !/\s/.test(f.title) && f.title !== info.title) return { title: info.title, url: f.title };
    return { title: f.title, url: info.url };
  }
  if (l.tabId !== undefined) {
    const tab = tabs?.(l.tabId);
    const f = splitFields(l.text);
    if (f.url !== undefined) return { title: f.title, url: f.url };
    if (normalizeUrl(f.title) && !/\s/.test(f.title)) return { title: tab?.title ?? '', url: f.title };
    if (!tab) return { line: l.line, message: 'Unknown tab: put it with its URL (gd shows URLs in the tab buffer)' };
    return { title: f.title, url: tab.url };
  }
  if (isNewFolder(l.text)) return folderName(l.text) ? { title: folderName(l.text) } : { line: l.line, message: NAMELESS_FOLDER };
  const f = splitFields(l.text);
  if (f.url !== undefined) return { title: f.title, url: f.url };
  return { title: '', url: f.title };
}

function pathText(info: Pick<NodeInfo, 'path'>, name: string): string {
  return [...info.path, name].join('/');
}

/**
 * Compare the buffer with what was rendered and work out the bookmark API calls. Lines
 * outside the rendered scope are never touched.
 */
export function planBookmarks(
  base: RenderedBookmarks,
  text: string,
  view: View,
  tabs?: TabLookup,
): BookmarkPlanResult {
  const errors: LineError[] = [];
  const creates: BookmarkCreate[] = [];
  const updates: BookmarkPlan['updates'] = [];
  const changes: BookmarkPlan['changes'] = [];
  const seen = new Set<string>();
  const folders = new Map<string, { ref: Ref; children: Ref[] }>();
  const folderOrder: string[] = [];
  /** The folder open at each depth: its key, and whether it is managed. */
  const stack: { key: string; ref: Ref; managed: boolean; name: string; path: string[]; line: number }[] = [];
  /** New parent of each existing node. */
  const parentOf = new Map<string, string>();
  const lineOf = new Map<string, number>();
  let topIndex = 0;
  let syncing = false;
  const raw = text.split('\n');
  /** IDs still in the buffer, to tell a deleted folder line from a mis-indented one. */
  const present = new Set(raw.map(bookmarkIdOf).filter((id): id is string => id !== undefined));
  /** Deleted folders already reported, so their other lines do not repeat the error. */
  const reported = new Set<string>();

  const keyOf = (ref: Ref) => ('id' in ref ? `id:${ref.id}` : `new:${ref.key}`);
  const addFolder = (ref: Ref) => {
    const k = keyOf(ref);
    if (!folders.has(k)) {
      folders.set(k, { ref, children: [] });
      folderOrder.push(k);
    }
    return k;
  };

  for (let i = 0; i < raw.length; i++) {
    const l = parseBookmarkLine(raw[i]!, i);
    if ('message' in l) {
      errors.push(l);
      continue;
    }
    if (l.kind === 'blank') continue;

    if (l.depth === 0) {
      const id = l.id;
      if (id === undefined || !base.top.includes(id) || seen.has(id)) {
        errors.push({ line: i, message: `${TOP_ERROR}. Indent this line into one of them (>>)` });
        continue;
      }
      if (base.top[topIndex] !== id) errors.push({ line: i, message: TOP_ERROR });
      topIndex = base.top.indexOf(id) + 1;
      seen.add(id);
      const info = base.nodes.get(id)!;
      const read = readBookmarkLine(l.text, info, view, i);
      if ('message' in read || read.title !== undefined) errors.push({ line: i, message: TOP_ERROR });
      const ref = { id };
      stack.length = 0;
      stack.push({ key: addFolder(ref), ref, managed: info.managed, name: info.title, path: [info.title], line: i });
      continue;
    }

    if (l.depth > stack.length) {
      const was = l.id !== undefined ? base.nodes.get(base.nodes.get(l.id)?.parentId ?? '') : undefined;
      if (was?.folder && was.depth > 0 && !present.has(was.id)) {
        if (!reported.has(was.id)) errors.push({ line: i, message: deletedFolderMessage(was.title) });
        reported.add(was.id);
        continue;
      }
      errors.push({
        line: i,
        message: stack.length === 0 ? 'No top folder above this line' : 'Indented under a bookmark or more than one level. Only folders (lines ending in /) hold other lines',
      });
      continue;
    }
    stack.length = l.depth;
    const parent = stack[l.depth - 1]!;
    if (parent.managed) {
      const info = l.id !== undefined ? base.nodes.get(l.id) : undefined;
      if (!info?.managed || seen.has(l.id!) || info.parentId !== ('id' in parent.ref ? parent.ref.id : '')) {
        errors.push({ line: i, message: MANAGED_ERROR });
        continue;
      }
    }

    const existing = l.id !== undefined && !seen.has(l.id) ? base.nodes.get(l.id) : undefined;
    if (l.id !== undefined && !base.nodes.has(l.id)) {
      errors.push({ line: i, message: 'Unknown bookmark. Ctrl-L reloads the buffer' });
      continue;
    }

    let ref: Ref;
    let isFolder: boolean;
    let name: string;
    if (existing) {
      seen.add(existing.id);
      if (existing.top) {
        errors.push({ line: i, message: TOP_ERROR });
        continue;
      }
      const read = readBookmarkLine(l.text, existing, view, i);
      if ('message' in read) {
        errors.push(read);
        // Its contents are still read, so that only this line is reported.
        if (existing.folder) {
          const ref = { id: existing.id };
          stack.push({ key: addFolder(ref), ref, managed: false, name: existing.title, path: [...parent.path, existing.title], line: i });
        }
        continue;
      }
      if (existing.managed && (read.title !== undefined || read.url !== undefined)) {
        errors.push({ line: i, message: MANAGED_ERROR });
        continue;
      }
      ref = { id: existing.id };
      isFolder = existing.folder;
      name = read.title ?? existing.title;
      if (existing.syncing && (read.title !== undefined || read.url !== undefined)) syncing = true;
      if (read.title !== undefined || read.url !== undefined) updates.push({ id: existing.id, ...read });
      if (read.title !== undefined) {
        changes.push({ section: 'Rename', text: `~ ${existing.folder ? 'folder ' : ''}${existing.title} → ${read.title}` });
      }
      if (read.url !== undefined) changes.push({ section: 'Change URL', text: `~ ${name}: ${existing.url} → ${read.url}` });
      const parentId = 'id' in parent.ref ? parent.ref.id : `new:${parent.ref.key}`;
      if (existing.managed && parentId !== existing.parentId) {
        errors.push({ line: i, message: MANAGED_ERROR });
        continue;
      }
      parentOf.set(existing.id, parentId);
      lineOf.set(existing.id, i);
      if (parentId !== existing.parentId) {
        if (existing.syncing) syncing = true;
        changes.push({ section: 'Move', text: `→ ${name}${isFolder ? '/' : ''}: ${existing.path.join('/')} → ${parent.path.join('/')}` });
      }
    } else {
      const fields = newFields(l, base, tabs);
      if ('message' in fields) {
        errors.push(fields);
        if (l.id === undefined && isNewFolder(l.text)) {
          const ref = { key: `L${i}` };
          stack.push({ key: addFolder(ref), ref, managed: false, name: '', path: [...parent.path, ''], line: i });
        }
        continue;
      }
      if (fields.url !== undefined) {
        const url = normalizeBookmarkUrl(fields.url);
        if (!url) {
          errors.push({ line: i, message: `"${fields.url}" is not a URL. A new folder ends in /` });
          continue;
        }
        fields.url = url;
      }
      const key = `L${i}`;
      ref = { key };
      isFolder = fields.url === undefined;
      name = fields.title;
      creates.push({ key, parent: parent.ref, title: fields.title, url: fields.url, line: i });
      const what = isFolder ? `${fields.title}/` : `${fields.title || fields.url}`;
      changes.push({ section: 'Create', text: `+ ${what} → ${parent.path.join('/')}` });
    }

    folders.get(parent.key)!.children.push(ref);
    if (isFolder) {
      stack.push({ key: addFolder(ref), ref, managed: existing?.managed ?? false, name, path: [...parent.path, name], line: i });
    }
  }

  for (const id of base.top) {
    if (seen.has(id)) continue;
    errors.push({ line: Math.max(raw.length - 1, 0), message: `${base.nodes.get(id)!.title} was deleted. ${TOP_ERROR}; u undoes` });
  }

  // Deleted: rendered nodes that are no longer in the buffer.
  const deleted = [...base.nodes.values()].filter((n) => !seen.has(n.id) && !n.top);
  const deletedIds = new Set(deleted.map((n) => n.id));
  const removes: string[] = [];
  /** Bookmarks deleted with a folder: those still inside it, at any depth. */
  const removedWith = new Map<string, number>();
  for (const n of deleted) {
    if (n.folder || n.separator) continue;
    for (let p = base.nodes.get(n.parentId); p && deletedIds.has(p.id); p = base.nodes.get(p.parentId)) {
      removedWith.set(p.id, (removedWith.get(p.id) ?? 0) + 1);
    }
  }
  for (const n of deleted) {
    if (n.managed) {
      errors.push({ line: 0, message: `${n.title}: ${MANAGED_ERROR}. u undoes the delete` });
      continue;
    }
    if (deletedIds.has(n.parentId)) continue;
    removes.push(n.id);
    if (n.syncing) syncing = true;
    const inside = removedWith.get(n.id) ?? 0;
    const counted = n.folder ? ` (${inside} bookmark${inside === 1 ? '' : 's'})` : '';
    if (n.separator) {
      changes.push({ section: 'Delete', text: `− separator in ${n.path.join('/')}` });
      continue;
    }
    changes.push({ section: 'Delete', text: `− ${pathText(n, n.folder ? `${n.title}/` : n.title)}${counted}` });
  }

  // A deleted folder line leaves its contents indented under the folder above it. Moving
  // them there by accident is refused; unindent them (<<) or delete them too.
  for (const n of deleted) {
    if (!n.folder) continue;
    const earlierSiblings = new Set(
      [...base.nodes.values()].filter((s) => s.parentId === n.parentId && s.folder && s.index < n.index).map((s) => s.id),
    );
    for (const c of base.nodes.values()) {
      if (c.parentId !== n.id || !seen.has(c.id)) continue;
      const now = parentOf.get(c.id);
      if (now !== undefined && earlierSiblings.has(now)) {
        errors.push({
          line: lineOf.get(c.id)!,
          message: deletedFolderMessage(n.title),
        });
        break;
      }
    }
  }

  if (errors.length > 0) return { ok: false, errors: errors.sort((a, b) => a.line - b.line) };

  // Reordering within a folder: a node whose place among its surviving siblings changed.
  for (const k of folderOrder) {
    const f = folders.get(k)!;
    if (!('id' in f.ref)) continue;
    const parentId = f.ref.id;
    const now = f.children.filter((r): r is { id: string } => 'id' in r && base.nodes.get(r.id)?.parentId === parentId).map((r) => r.id);
    const before = [...now].sort((a, b) => base.nodes.get(a)!.index - base.nodes.get(b)!.index);
    if (now.some((id, i) => id !== before[i])) {
      changes.push({ section: 'Move', text: `↕ reorder in ${pathText(base.nodes.get(parentId)!, base.nodes.get(parentId)!.title)}` });
    }
  }

  const warnings: string[] = [];
  if (syncing) warnings.push('These bookmarks are synced: the changes also apply on your other signed-in devices');
  const removedCount = removes.reduce((n, id) => {
    const info = base.nodes.get(id)!;
    return n + (info.folder ? (removedWith.get(id) ?? 0) : info.separator ? 0 : 1);
  }, 0);
  if (removedCount > 0) warnings.push(`Deleting ${removedCount} bookmark${removedCount === 1 ? '' : 's'}. They are saved first; :undowrite puts them back`);

  // Only folders whose children changed need moves.
  const changed = folderOrder
    .map((k) => folders.get(k)!)
    .filter((f) => {
      if (!('id' in f.ref)) return true;
      const id = f.ref.id;
      const before = [...base.nodes.values()]
        .filter((n) => n.parentId === id && parentOf.get(n.id) === id)
        .sort((a, b) => a.index - b.index)
        .map((n) => n.id);
      return f.children.length !== before.length || f.children.some((r, i) => !('id' in r) || r.id !== before[i]);
    });

  return { ok: true, plan: { creates, folders: changed, updates, removes, changes, warnings } };
}
