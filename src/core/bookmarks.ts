/**
 * The bookmark buffer: Chrome's bookmark tree as indented text, one line per bookmark or
 * folder, and the plan that turns an edited buffer into bookmark API calls.
 *
 *     /b1 Bookmarks bar/
 *         /b7 Work/
 *             /b8 Jira<TAB>https://jira.example.com/
 *         /b9 Weather<TAB>https://weather.example.com/
 *
 * Folders end in `/`; one indent (4 spaces) per level. Lines at depth 0 are the buffer's
 * top folders (Bookmarks bar, Other bookmarks, or the folder the buffer is rooted at) and
 * cannot be changed. Unlike tabs, bookmarks can be renamed.
 */

import { normalizeUrl } from './parse';
import { INDENT, URL_SEP, displayTitle, displayUrl, tabText, type View } from './render';
import type { LineError } from './types';

/** The parts of `chrome.bookmarks.BookmarkTreeNode` that Tabspoon uses. */
export interface BookmarkNode {
  id: string;
  parentId?: string;
  index?: number;
  title: string;
  url?: string;
  dateAdded?: number;
  unmodifiable?: string;
  /** Chrome 134+: which top folder this is, such as 'bookmarks-bar'. */
  folderType?: string;
  /** Chrome 134+: stored in the user's account rather than only on this device. */
  syncing?: boolean;
  children?: BookmarkNode[];
}

export interface NodeInfo {
  id: string;
  parentId: string;
  index: number;
  folder: boolean;
  depth: number;
  /** A top line of the buffer: cannot be renamed, moved or deleted. */
  top: boolean;
  /** Set by an administrator: read-only, with everything in it. */
  managed: boolean;
  syncing: boolean;
  title: string;
  url?: string;
  /** Folder names from the top line down to this node's parent. */
  path: string[];
  /** Bookmarks inside a folder, at any depth. */
  count: number;
}

export interface RenderedBookmarks {
  text: string;
  /** Node id of each line. */
  lines: string[];
  /** Titles and URLs as rendered, keyed by numeric id, as the view switch expects. */
  titles: Map<number, string>;
  urls: Map<number, string>;
  nodes: Map<string, NodeInfo>;
  /** Ids of the depth-0 lines, in order. */
  top: string[];
}

export const BOOKMARK_PREFIX = /^(\s*\/b(\d+) )(.*)$/;

export function bookmarkPrefix(id: string): string {
  return `/b${id} `;
}

/** Find a node by id in a tree. */
export function findNode(root: BookmarkNode, id: string): BookmarkNode | undefined {
  if (root.id === id) return root;
  for (const c of root.children ?? []) {
    const found = findNode(c, id);
    if (found) return found;
  }
  return undefined;
}

/**
 * Find a folder by a path such as `Work` or `Bookmarks bar/Work/Docs`, matching the end of
 * each folder's path, case-insensitively. The shortest match wins.
 */
export function findFolder(root: BookmarkNode, path: string): BookmarkNode | undefined {
  const want = path.split('/').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (want.length === 0) return undefined;
  let best: { node: BookmarkNode; depth: number } | undefined;
  const walk = (node: BookmarkNode, names: string[]) => {
    for (const c of node.children ?? []) {
      if (c.url !== undefined) continue;
      const here = [...names, c.title.toLowerCase()];
      const tail = here.slice(-want.length);
      if (tail.length === want.length && tail.every((n, i) => n === want[i]) && (!best || here.length < best.depth)) {
        best = { node: c, depth: here.length };
      }
      walk(c, here);
    }
  };
  walk(root, []);
  return best?.node;
}

function deletedFolderMessage(title: string): string {
  return `The folder ${title}/ was deleted but this line was in it. Delete its contents too, or unindent them (<<) to keep them`;
}

/** Every folder's path below the top, such as `Bookmarks bar/Work`, for completion. */
export function folderPaths(root: BookmarkNode): string[] {
  const out: string[] = [];
  const walk = (node: BookmarkNode, path: string) => {
    for (const c of node.children ?? []) {
      if (c.url !== undefined) continue;
      const here = path ? `${path}/${c.title}` : c.title;
      out.push(here);
      walk(c, here);
    }
  };
  walk(root, '');
  return out;
}

/**
 * Render the tree, or the subtree of `rootId`. Top folders that share a name (an account
 * and a device-only bookmarks bar) get `(account)` or `(this device)` after it.
 */
export function renderBookmarks(tree: BookmarkNode, options: { view: View; rootId?: string }): RenderedBookmarks {
  const rooted = options.rootId !== undefined ? findNode(tree, options.rootId) : undefined;
  const tops = rooted ? [rooted] : (tree.children ?? []);
  const out: string[] = [];
  const lines: string[] = [];
  const titles = new Map<number, string>();
  const urls = new Map<number, string>();
  const nodes = new Map<string, NodeInfo>();
  const shared = new Set(tops.map((t) => t.title).filter((t, i, all) => all.indexOf(t) !== i));

  const walk = (node: BookmarkNode, depth: number, parentId: string, index: number, managed: boolean, path: string[]): number => {
    const folder = node.url === undefined;
    const isManaged = managed || node.unmodifiable === 'managed';
    let title = folder ? node.title.replace(/\s+/g, ' ').trim() : displayTitle(node.title, node.url!);
    if (depth === 0 && shared.has(node.title) && node.syncing !== undefined) title += node.syncing ? ' (account)' : ' (this device)';
    const prefix = INDENT.repeat(depth) + bookmarkPrefix(node.id);
    titles.set(Number(node.id), title);
    const info: NodeInfo = {
      id: node.id,
      parentId,
      index,
      folder,
      depth,
      top: depth === 0,
      managed: isManaged,
      syncing: node.syncing === true,
      title,
      url: node.url,
      path,
      count: 0,
    };
    nodes.set(node.id, info);
    lines.push(node.id);
    if (folder) {
      out.push(`${prefix}${title}/`);
      let count = 0;
      (node.children ?? []).forEach((c, i) => {
        count += walk(c, depth + 1, node.id, i, isManaged, [...path, title]);
      });
      info.count = count;
      return count;
    }
    const url = displayUrl(node.url!);
    if (url !== undefined) urls.set(Number(node.id), url);
    out.push(prefix + tabText(title, url, options.view));
    return 1;
  };
  tops.forEach((t, i) => walk(t, 0, t.parentId ?? '0', t.index ?? i, false, []));
  return { text: out.join('\n'), lines, titles, urls, nodes, top: tops.map((t) => t.id) };
}

export type BookmarkLine =
  | { kind: 'blank'; line: number }
  | {
      kind: 'node';
      line: number;
      depth: number;
      /** Existing bookmark or folder. */
      id?: string;
      /** A tab line put here from the tab buffer. */
      tabId?: number;
      /** A tab group header put here from the tab buffer: becomes a folder. */
      groupId?: number;
      /** The text after the id, trimmed. */
      text: string;
    };

const LINE = /^([ \t]*)(?:\/(b|g)?(\d+) )?(.*)$/;

export function parseBookmarkLine(raw: string, line: number): BookmarkLine | LineError {
  const m = LINE.exec(raw)!;
  const indent = (m[1] ?? '').replace(/\t/g, INDENT).length;
  const kind = m[2];
  const id = m[3];
  const text = (m[4] ?? '').trim();
  if (id === undefined && text === '') return { kind: 'blank', line };
  if (indent % INDENT.length !== 0) return { line, message: 'Indent by 4 spaces per level' };
  const node: BookmarkLine = { kind: 'node', line, depth: indent / INDENT.length, text };
  if (kind === 'b') node.id = id;
  else if (kind === 'g') node.groupId = Number(id);
  else if (id !== undefined) node.tabId = Number(id);
  return node;
}

/** What a tab line put into the bookmark buffer stands for. */
export type TabLookup = (id: number) => { title: string; url: string } | undefined;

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
const NAMELESS_FOLDER = 'A folder needs a name before the /';
const MANAGED_ERROR = 'Managed bookmarks are read-only (set by an administrator)';

/** A folder line's name: the text without its final `/`. */
function folderName(text: string): string {
  return text.endsWith('/') ? text.slice(0, -1).trim() : text;
}

/** Whether a new line, without id, is a folder: it ends in `/` and is not a URL. */
export function isNewFolder(text: string): boolean {
  return !text.includes(URL_SEP) && text.endsWith('/') && normalizeUrl(text) === undefined;
}

function splitFields(text: string): { title: string; url?: string } {
  const at = text.lastIndexOf(URL_SEP);
  if (at === -1) return { title: text.trim() };
  return { title: text.slice(0, at).trim(), url: text.slice(at + 1).trim() };
}

/**
 * What an existing bookmark's line asks for, read as `view` renders it: a changed title
 * renames, a changed URL must be valid.
 */
export function readBookmarkLine(
  text: string,
  info: Pick<NodeInfo, 'title' | 'url' | 'folder'>,
  view: View,
  line: number,
): { title?: string; url?: string } | LineError {
  if (info.folder) {
    if (text.includes(URL_SEP) && splitFields(text).url) return { line, message: 'Folders have no URL' };
    const name = folderName(splitFields(text).title);
    if (name === '') return { line, message: NAMELESS_FOLDER };
    return name !== info.title ? { title: name } : {};
  }
  const renderedUrl = info.url !== undefined ? displayUrl(info.url) : undefined;
  let { title, url } = splitFields(text);
  if (url === undefined && view === 'urls' && renderedUrl !== undefined) {
    url = title;
    title = info.title;
  }
  const out: { title?: string; url?: string } = {};
  if (title !== info.title) out.title = title;
  if (url !== undefined && url !== renderedUrl) {
    const valid = normalizeUrl(url);
    if (!valid) return { line, message: url ? `"${url}" is not a URL` : 'The URL is empty' };
    out.url = valid;
  }
  return out;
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
    if (info.folder) return folderName(l.text) ? { title: folderName(l.text) } : { line: l.line, message: NAMELESS_FOLDER };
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
  const present = new Set(raw.map((r) => /^\s*\/b(\d+) /.exec(r)?.[1]).filter((id): id is string => id !== undefined));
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
      if (!info || !info.managed || seen.has(l.id!) || info.parentId !== ('id' in parent.ref ? parent.ref.id : '')) {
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
        const url = normalizeUrl(fields.url);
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
    if (n.folder) continue;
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
  const removedCount = removes.reduce((n, id) => n + (base.nodes.get(id)!.folder ? (removedWith.get(id) ?? 0) : 1), 0);
  if (removes.length > 0) warnings.push(`Deleting ${removedCount} bookmark${removedCount === 1 ? '' : 's'}. They are saved first; :undowrite puts them back`);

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

/** A removed subtree, as saved in the write journal. */
export interface SavedNode {
  title: string;
  url?: string;
  children?: SavedNode[];
}

export interface JournalEntry {
  time: number;
  removed: { parentId: string; index: number; path: string[]; node: SavedNode }[];
}

export function saveNode(node: BookmarkNode): SavedNode {
  return node.url !== undefined
    ? { title: node.title, url: node.url }
    : { title: node.title, children: (node.children ?? []).map(saveNode) };
}

/**
 * Lines that recreate saved nodes, indented under a parent at `depth`. They have no ids,
 * so writing them creates new bookmarks.
 */
export function restoreLines(node: SavedNode, depth: number): string[] {
  const indent = INDENT.repeat(depth);
  if (node.url !== undefined) return [indent + node.title + URL_SEP + node.url];
  return [indent + `${node.title}/`, ...(node.children ?? []).flatMap((c) => restoreLines(c, depth + 1))];
}

/**
 * Put a journal entry back into the buffer: each removed node goes at the end of its old
 * folder if that folder is in the buffer, else under the first top folder.
 */
export function restoreEntry(lines: string[], entry: JournalEntry): { lines: string[]; restored: number; firstLine: number } {
  const out = [...lines];
  let restored = 0;
  let firstLine = -1;
  for (const r of entry.removed) {
    let at = out.findIndex((l) => new RegExp(`^\\s*\\/b${r.parentId} `).test(l));
    if (at === -1) at = out.findIndex((l) => /^\/b\d+ /.test(l));
    if (at === -1) continue;
    const depth = (out[at]!.length - out[at]!.trimStart().length) / INDENT.length;
    let end = at + 1;
    while (end < out.length && out[end]!.trim() !== '' && out[end]!.length - out[end]!.trimStart().length > depth * INDENT.length) end++;
    const add = restoreLines(r.node, depth + 1);
    out.splice(end, 0, ...add);
    if (firstLine === -1 || end < firstLine) firstLine = end;
    restored += countSaved(r.node);
  }
  return { lines: out, restored, firstLine };
}

function countSaved(n: SavedNode): number {
  return n.url !== undefined ? 1 : (n.children ?? []).reduce((s, c) => s + countSaved(c), 0);
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** The standard bookmarks HTML file that Chrome and other browsers import. */
export function exportHtml(nodes: BookmarkNode[]): string {
  const out = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
  ];
  const walk = (n: BookmarkNode, depth: number) => {
    const pad = '    '.repeat(depth);
    const added = n.dateAdded ? ` ADD_DATE="${Math.floor(n.dateAdded / 1000)}"` : '';
    if (n.url !== undefined) {
      out.push(`${pad}<DT><A HREF="${escapeHtml(n.url)}"${added}>${escapeHtml(n.title)}</A>`);
      return;
    }
    // Browsers import the folder marked this way as their bookmarks bar. Before Chrome 134
    // there is no folderType, and the bar is always id 1.
    const bar = n.folderType === 'bookmarks-bar' || (n.folderType === undefined && n.id === '1') ? ' PERSONAL_TOOLBAR_FOLDER="true"' : '';
    out.push(`${pad}<DT><H3${added}${bar}>${escapeHtml(n.title)}</H3>`, `${pad}<DL><p>`);
    for (const c of n.children ?? []) walk(c, depth + 1);
    out.push(`${pad}</DL><p>`);
  };
  for (const n of nodes) walk(n, 1);
  out.push('</DL><p>');
  return out.join('\n') + '\n';
}

interface Block {
  start: number;
  /** Line after the block: the line and everything indented under it. */
  end: number;
  depth: number;
  folder: boolean;
  title: string;
  url?: string;
}

/** The line at `i` with its subtree, read with the rendered info for lines without a URL. */
function blockAt(lines: string[], i: number, nodes: Map<string, NodeInfo>, view: View): Block | undefined {
  const l = parseBookmarkLine(lines[i]!, i);
  if ('message' in l || l.kind !== 'node') return undefined;
  let end = i + 1;
  while (end < lines.length) {
    const next = parseBookmarkLine(lines[end]!, end);
    if ('message' in next || next.kind !== 'node' || next.depth <= l.depth) break;
    end++;
  }
  const info = l.id !== undefined ? nodes.get(l.id) : undefined;
  const folder = info ? info.folder : l.groupId !== undefined || isNewFolder(l.text);
  if (folder) return { start: i, end, depth: l.depth, folder, title: folderName(splitFields(l.text).title) };
  const f = splitFields(l.text);
  if (f.url !== undefined) return { start: i, end, depth: l.depth, folder, title: f.title, url: f.url };
  if (info?.url !== undefined && view === 'urls') return { start: i, end, depth: l.depth, folder, title: info.title, url: f.title };
  return { start: i, end, depth: l.depth, folder, title: f.title, url: info?.url ?? (l.id === undefined ? f.title : undefined) };
}

export type BookmarkSortKey = 'title' | 'url' | 'domain';

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '~';
  }
}

/**
 * :sort in the bookmark buffer. Siblings whose line is in `[from, to]` are sorted, each with
 * everything inside it, folders first, as Chrome's own sort does. Top folders stay put.
 */
export function sortBookmarkLines(
  lines: string[],
  from: number,
  to: number,
  options: { key: BookmarkSortKey; reverse: boolean },
  nodes: Map<string, NodeInfo>,
  view: View,
): string[] {
  const keyOf = (b: Block) =>
    options.key === 'title' || b.folder ? b.title : options.key === 'url' ? (b.url ?? '').replace(/^https?:\/\/(www\.)?/, '') : `${hostOf(b.url ?? '')} ${b.title}`;
  const sortChildren = (start: number, end: number): string[] => {
    const blocks: Block[] = [];
    for (let i = start; i < end; ) {
      const b = blockAt(lines, i, nodes, view);
      if (!b) {
        blocks.push({ start: i, end: i + 1, depth: -1, folder: false, title: '' });
        i++;
        continue;
      }
      blocks.push(b);
      i = b.end;
    }
    const inner = (b: Block) => (b.folder ? [lines[b.start]!, ...sortChildren(b.start + 1, b.end)] : lines.slice(b.start, b.end));
    const movable = blocks.filter((b) => b.depth > 0 && b.start >= from && b.start <= to);
    const sorted = [...movable].sort(
      (a, b) => Number(b.folder) - Number(a.folder) || collator.compare(keyOf(a), keyOf(b)) * (options.reverse ? -1 : 1) || a.start - b.start,
    );
    let next = 0;
    return blocks.flatMap((b) => inner(movable.includes(b) ? sorted[next++]! : b));
  };
  return sortChildren(0, lines.length);
}

/** :dedup in the bookmark buffer: of bookmarks with the same URL (without fragment), keep the first. */
export function dedupBookmarkLines(
  lines: string[],
  from: number,
  to: number,
  nodes: Map<string, NodeInfo>,
  view: View,
  key: (url: string) => string,
): { lines: string[]; removed: number } {
  const seen = new Set<string>();
  const drop = new Set<number>();
  for (let i = from; i <= to && i < lines.length; i++) {
    const b = blockAt(lines, i, nodes, view);
    if (!b || b.folder || !b.url || b.depth === 0) continue;
    const info = /\/b(\d+) /.exec(lines[i]!)?.[1];
    if (info && nodes.get(info)?.managed) continue;
    const k = key(b.url);
    if (seen.has(k)) drop.add(i);
    else seen.add(k);
  }
  return { lines: lines.filter((_, i) => !drop.has(i)), removed: drop.size };
}

/** :cleanurls in the bookmark buffer; a changed line gets its URL as text in every view. */
export function cleanBookmarkUrls(
  lines: string[],
  from: number,
  to: number,
  nodes: Map<string, NodeInfo>,
  view: View,
  clean: (url: string) => string | undefined,
): { lines: string[]; changed: number } {
  let changed = 0;
  const out = lines.map((raw, i) => {
    if (i < from || i > to) return raw;
    const b = blockAt(lines, i, nodes, view);
    if (!b || b.folder || !b.url) return raw;
    const id = /\/b(\d+) /.exec(raw)?.[1];
    if (id && nodes.get(id)?.managed) return raw;
    const cleaned = clean(b.url);
    if (!cleaned) return raw;
    changed++;
    const prefix = /^\s*(?:\/[bg]?\d+ )?/.exec(raw)![0];
    if (!raw.includes(URL_SEP) && (!id || view === 'urls')) return prefix + cleaned;
    return prefix + (b.title ? b.title + URL_SEP : '') + cleaned;
  });
  return { lines: out, changed };
}
