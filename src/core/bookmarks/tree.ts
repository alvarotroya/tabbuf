import type { BookmarkNode } from './types';

export function isSeparator(node: Pick<BookmarkNode, 'type'>): boolean {
  return node.type === 'separator';
}

export function isFolder(node: Pick<BookmarkNode, 'type' | 'url'>): boolean {
  return node.url === undefined && !isSeparator(node);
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
      if (!isFolder(c)) continue;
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

/** Every folder's path below the top, such as `Bookmarks bar/Work`, for completion. */
export function folderPaths(root: BookmarkNode): string[] {
  const out: string[] = [];
  const walk = (node: BookmarkNode, path: string) => {
    for (const c of node.children ?? []) {
      if (!isFolder(c)) continue;
      const here = path ? `${path}/${c.title}` : c.title;
      out.push(here);
      walk(c, here);
    }
  };
  walk(root, '');
  return out;
}
