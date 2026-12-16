/**
 * The hidden id at the start of a line: `/123 ` a tab, `/g45 ` a tab group, `/b67 ` a
 * bookmark or folder. Bookmark ids are digits in Chrome and 12-character GUIDs such as
 * `toolbar_____` in Firefox.
 */
export const BOOKMARK_ID = String.raw`(?:\d+|[\w-]{12})`;

/** Indent, then the whole prefix with its space; then a tab id, a group id or a bookmark id. */
export const ID_PREFIX = new RegExp(String.raw`^(\s*)(\/(?:(\d+)|g(\d+)|b(${BOOKMARK_ID})) )`);

export type LineId = { kind: 'tab'; id: number } | { kind: 'group'; id: number } | { kind: 'bookmark'; id: string };

/** The id prefix of a line: where it starts and ends in `text`, and what it names. */
export function lineId(text: string): { start: number; end: number; id: LineId } | undefined {
  const m = ID_PREFIX.exec(text);
  if (!m) return undefined;
  const start = m[1]!.length;
  const end = start + m[2]!.length;
  if (m[3] !== undefined) return { start, end, id: { kind: 'tab', id: Number(m[3]) } };
  if (m[4] !== undefined) return { start, end, id: { kind: 'group', id: Number(m[4]) } };
  return { start, end, id: { kind: 'bookmark', id: m[5]! } };
}

/** The bookmark id of a line, if it has one. */
export function bookmarkIdOf(text: string): string | undefined {
  const l = lineId(text);
  return l?.id.kind === 'bookmark' ? l.id.id : undefined;
}

export function bookmarkPrefix(id: string): string {
  return `/b${id} `;
}

/** How a buffer's lines name the items whose rendered titles and URLs are kept. */
export interface IdLines<K> {
  /** Groups: 1 the prefix with its indent, 2 the id, 3 the text after it. */
  pattern: RegExp;
  key(id: string): K;
}

export const TAB_LINES: IdLines<number> = { pattern: /^(\s*\/(\d+) )(.*)$/, key: Number };

export const BOOKMARK_LINES: IdLines<string> = {
  pattern: new RegExp(String.raw`^(\s*\/b(${BOOKMARK_ID}) )(.*)$`),
  key: (id) => id,
};
