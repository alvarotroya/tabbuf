import { BOOKMARK_ID } from '../ids';
import { normalizeUrl } from '../parse';
import { INDENT, URL_SEP, displayUrl, type View } from '../render';
import { SEPARATOR } from './render';
import type { LineError } from '../types';
import type { NodeInfo } from './types';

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

const LINE = new RegExp(String.raw`^([ \t]*)(?:\/(?:b(${BOOKMARK_ID})|(g)?(\d+)) )?(.*)$`);

export function parseBookmarkLine(raw: string, line: number): BookmarkLine | LineError {
  const m = LINE.exec(raw)!;
  const indent = (m[1] ?? '').replace(/\t/g, INDENT).length;
  const bookmarkId = m[2];
  const group = m[3] === 'g';
  const id = m[4];
  const text = (m[5] ?? '').trim();
  if (bookmarkId === undefined && id === undefined && text === '') return { kind: 'blank', line };
  if (indent % INDENT.length !== 0) return { line, message: 'Indent by 4 spaces per level' };
  const node: BookmarkLine = { kind: 'node', line, depth: indent / INDENT.length, text };
  if (bookmarkId !== undefined) node.id = bookmarkId;
  else if (group) node.groupId = Number(id);
  else if (id !== undefined) node.tabId = Number(id);
  return node;
}

export const SEPARATOR_EDITED = 'Separators cannot be edited, only moved or deleted';

export const NAMELESS_FOLDER = 'A folder needs a name before the /';

/** A folder line's name: the text without its final `/`. */
export function folderName(text: string): string {
  return text.endsWith('/') ? text.slice(0, -1).trim() : text;
}

/** Whether a new line, without id, is a folder: it ends in `/` and is not a URL. */
export function isNewFolder(text: string): boolean {
  return !text.includes(URL_SEP) && text.endsWith('/') && normalizeUrl(text) === undefined;
}

export function splitFields(text: string): { title: string; url?: string } {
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
  info: Pick<NodeInfo, 'title' | 'url' | 'folder' | 'separator'>,
  view: View,
  line: number,
): { title?: string; url?: string } | LineError {
  if (info.separator) return text === SEPARATOR ? {} : { line, message: SEPARATOR_EDITED };
  if (info.folder) {
    if (text.includes(URL_SEP) && splitFields(text).url) return { line, message: 'Folders have no URL' };
    const name = folderName(splitFields(text).title);
    // Browsers allow untitled folders; only naming one that way is refused.
    if (name === '' && info.title !== '') return { line, message: NAMELESS_FOLDER };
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
