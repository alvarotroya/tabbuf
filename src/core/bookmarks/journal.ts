import { bookmarkIdOf } from '../ids';
import { INDENT, URL_SEP } from '../render';
import { isSeparator } from './tree';
import type { BookmarkNode } from './types';

/** A removed subtree, as saved in the write journal. */
export interface SavedNode {
  /** A Firefox separator; not restored, since the buffer cannot create one. */
  separator?: true;
  title: string;
  url?: string;
  children?: SavedNode[];
}

export interface JournalEntry {
  time: number;
  removed: { parentId: string; index: number; path: string[]; node: SavedNode }[];
}

export function saveNode(node: BookmarkNode): SavedNode {
  if (isSeparator(node)) return { separator: true, title: '' };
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
  if (node.separator) return [];
  // An untitled bookmark is just its URL: a line starting with a tab would read as indented.
  if (node.url !== undefined) return [indent + (node.title ? node.title + URL_SEP : '') + node.url];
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
    let at = out.findIndex((l) => bookmarkIdOf(l) === r.parentId);
    if (at === -1) at = out.findIndex((l) => !/^\s/.test(l) && bookmarkIdOf(l) !== undefined);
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
  if (n.separator) return 0;
  return n.url !== undefined ? 1 : (n.children ?? []).reduce((s, c) => s + countSaved(c), 0);
}
