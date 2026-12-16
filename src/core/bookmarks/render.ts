import { bookmarkPrefix } from '../ids';
import { INDENT, displayTitle, displayUrl, tabText, type View } from '../render';
import { findNode, isSeparator } from './tree';
import type { BookmarkNode, NodeInfo, RenderedBookmarks } from './types';


/**
 * Render the tree, or the subtree of `rootId`. Top folders that share a name (an account
 * and a device-only bookmarks bar) get `(account)` or `(this device)` after it.
 */
/** The text of a separator line. */
export const SEPARATOR = '---';

export function renderBookmarks(tree: BookmarkNode, options: { view: View; rootId?: string }): RenderedBookmarks {
  const rooted = options.rootId !== undefined ? findNode(tree, options.rootId) : undefined;
  const tops = rooted ? [rooted] : (tree.children ?? []);
  const out: string[] = [];
  const lines: string[] = [];
  const titles = new Map<string, string>();
  const urls = new Map<string, string>();
  const nodes = new Map<string, NodeInfo>();
  const shared = new Set(tops.map((t) => t.title).filter((t, i, all) => all.indexOf(t) !== i));

  const walk = (node: BookmarkNode, depth: number, parentId: string, index: number, managed: boolean, path: string[]): number => {
    const separator = isSeparator(node);
    const folder = node.url === undefined && !separator;
    const url = separator ? undefined : node.url;
    const isManaged = managed || node.unmodifiable === 'managed';
    let title = separator ? SEPARATOR : folder ? node.title.replace(/\s+/g, ' ').trim() : displayTitle(node.title, url!);
    if (depth === 0 && shared.has(node.title) && node.syncing !== undefined) title += node.syncing ? ' (account)' : ' (this device)';
    const prefix = INDENT.repeat(depth) + bookmarkPrefix(node.id);
    titles.set(node.id, title);
    const info: NodeInfo = {
      id: node.id,
      parentId,
      index,
      folder,
      separator,
      depth,
      top: depth === 0,
      managed: isManaged,
      syncing: node.syncing === true,
      title,
      url,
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
    if (separator) {
      out.push(prefix + SEPARATOR);
      return 0;
    }
    const shown = displayUrl(url!);
    if (shown !== undefined) urls.set(node.id, shown);
    out.push(prefix + tabText(title, shown, options.view));
    return 1;
  };
  tops.forEach((t, i) => walk(t, 0, t.parentId ?? '0', t.index ?? i, false, []));
  return { text: out.join('\n'), lines, titles, urls, nodes, top: tops.map((t) => t.id) };
}
