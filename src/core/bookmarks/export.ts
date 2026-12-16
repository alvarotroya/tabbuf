import { isSeparator } from './tree';
import type { BookmarkNode } from './types';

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
    if (isSeparator(n)) {
      out.push(`${pad}<HR>`);
      return;
    }
    if (n.url !== undefined) {
      out.push(`${pad}<DT><A HREF="${escapeHtml(n.url)}"${added}>${escapeHtml(n.title)}</A>`);
      return;
    }
    // Browsers import the folder marked this way as their bookmarks bar. Before Chrome 134
    // there is no folderType, and the bar is always id 1; in Firefox it is toolbar_____.
    const isBar = n.folderType === 'bookmarks-bar' || (n.folderType === undefined && (n.id === '1' || n.id === 'toolbar_____'));
    const bar = isBar ? ' PERSONAL_TOOLBAR_FOLDER="true"' : '';
    out.push(`${pad}<DT><H3${added}${bar}>${escapeHtml(n.title)}</H3>`, `${pad}<DL><p>`);
    for (const c of n.children ?? []) walk(c, depth + 1);
    out.push(`${pad}</DL><p>`);
  };
  for (const n of nodes) walk(n, 1);
  out.push('</DL><p>');
  return out.join('\n') + '\n';
}
