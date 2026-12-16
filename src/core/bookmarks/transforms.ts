import { bookmarkIdOf, lineId } from '../ids';
import { URL_SEP, type View } from '../render';
import { folderName, isNewFolder, parseBookmarkLine, splitFields } from './parse';
import type { NodeInfo } from './types';

interface Block {
  start: number;
  /** Line after the block: the line and everything indented under it. */
  end: number;
  depth: number;
  folder: boolean;
  separator?: boolean;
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
  if (info?.separator) return { start: i, end, depth: l.depth, folder: false, separator: true, title: '' };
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
 * everything inside it, folders first, as Chrome's own sort does. Top folders stay put, and
 * Firefox separators too: the lines between two separators are sorted on their own.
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
    const sections: Block[][] = [[]];
    for (const b of blocks) {
      if (b.separator) sections.push([b], []);
      else sections.at(-1)!.push(b);
    }
    return sections.flatMap((section) => {
      const movable = section.filter((b) => b.depth > 0 && b.start >= from && b.start <= to);
      const sorted = [...movable].sort(
        (a, b) => Number(b.folder) - Number(a.folder) || collator.compare(keyOf(a), keyOf(b)) * (options.reverse ? -1 : 1) || a.start - b.start,
      );
      let next = 0;
      return section.flatMap((b) => inner(movable.includes(b) ? sorted[next++]! : b));
    });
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
    const info = bookmarkIdOf(lines[i]!);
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
    const id = bookmarkIdOf(raw);
    if (id && nodes.get(id)?.managed) return raw;
    const cleaned = clean(b.url);
    if (!cleaned) return raw;
    changed++;
    const prefix = raw.slice(0, lineId(raw)?.end ?? raw.length - raw.trimStart().length);
    if (!raw.includes(URL_SEP) && (!id || view === 'urls')) return prefix + cleaned;
    return prefix + (b.title ? b.title + URL_SEP : '') + cleaned;
  });
  return { lines: out, changed };
}
