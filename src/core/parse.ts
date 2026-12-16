import { URL_SEP } from './render';
import { GROUP_COLORS, type GroupColor, type LineError } from './types';

export type ParsedLine =
  | { kind: 'blank'; line: number }
  | {
      kind: 'header';
      line: number;
      /** Group id from the hidden prefix; undefined for a header typed by the user. */
      id?: number;
      name: string;
      color?: GroupColor;
      collapsed?: boolean;
    }
  | {
      kind: 'tab';
      line: number;
      indented: boolean;
      /** Tab id from the hidden prefix; undefined for a line typed by the user. */
      id?: number;
      /** A bookmark line put into the tab buffer: opens a new tab. */
      bookmarkId?: string;
      /** The whole text after the id, trimmed. */
      text: string;
      /** The text before the last tab character, or the whole text when there is none. */
      title: string;
      /** The text after the last tab character; undefined when the line has none. */
      url?: string;
    };

/** Matches the hidden id prefix: `/123 ` for tabs, `/g45 ` for groups. */
export const ID_PREFIX = /^(\s*)\/(g?)(\d+) /;

const LINE = /^(\s*)(?:\/(g?)(\d+) |\/b(\d+) )?(.*)$/;

export function parseLine(raw: string, line: number): ParsedLine | LineError {
  const m = LINE.exec(raw)!;
  const indent = m[1] ?? '';
  const isGroupId = m[2] === 'g';
  const id = m[3] === undefined ? undefined : Number(m[3]);
  const bookmarkId = m[4];
  const text = (m[5] ?? '').trim();

  if (id === undefined && bookmarkId === undefined && text === '') return { kind: 'blank', line };

  if (bookmarkId !== undefined) {
    // A bookmark folder put here becomes a new tab group, its bookmarks the group's tabs.
    if (!text.includes(URL_SEP) && text.endsWith('/') && normalizeUrl(text) === undefined) {
      return { kind: 'header', line, name: text.slice(0, -1).trim() };
    }
    return { kind: 'tab', line, indented: indent.length > 0, bookmarkId, text, ...splitUrl(m[5] ?? '') };
  }

  // The hidden prefix decides: a tab whose title starts with ## is still a tab.
  if (isGroupId || (id === undefined && text.startsWith('##'))) {
    if (!text.startsWith('##')) return { line, message: 'Group header must start with ##' };
    return parseHeader(text.slice(2).trim(), line, id);
  }

  return { kind: 'tab', line, indented: indent.length > 0, id, text, ...splitUrl(m[5] ?? '') };
}

/** Split a tab line's text into title and URL at the last tab character. */
export function splitUrl(text: string): { title: string; url?: string } {
  const at = text.lastIndexOf(URL_SEP);
  if (at === -1) return { title: text.trim() };
  return { title: text.slice(0, at).trim(), url: text.slice(at + 1).trim() };
}

function parseHeader(rest: string, line: number, id: number | undefined): ParsedLine | LineError {
  const m = /^(.*?)\s*\(([^()]*)\)$/.exec(rest);
  if (!m) return { kind: 'header', line, id, name: rest };

  const name = m[1] ?? '';
  let color: GroupColor | undefined;
  let collapsed: boolean | undefined;
  for (const attr of (m[2] ?? '').split(',').map((a) => a.trim().toLowerCase())) {
    if (attr === '') continue;
    if (attr === 'collapsed') collapsed = true;
    else if (attr === 'expanded') collapsed = false;
    else if (attr === 'gray') color = 'grey';
    else if ((GROUP_COLORS as readonly string[]).includes(attr)) color = attr as GroupColor;
    else {
      return {
        line,
        message: `Unknown group attribute "${attr}". Colours: ${GROUP_COLORS.join(', ')}; or "collapsed"`,
      };
    }
  }
  // An existing header without "collapsed" means expanded.
  if (collapsed === undefined && m[2] !== undefined && id !== undefined) collapsed = false;
  return { kind: 'header', line, id, name, color, collapsed };
}

export function parse(text: string): { lines: ParsedLine[]; errors: LineError[] } {
  const lines: ParsedLine[] = [];
  const errors: LineError[] = [];
  text.split('\n').forEach((raw, i) => {
    const result = parseLine(raw, i);
    if ('message' in result) errors.push(result);
    else lines.push(result);
  });
  return { lines, errors };
}

const OPENABLE_SCHEMES = ['http:', 'https:', 'file:', 'ftp:', 'chrome:', 'chrome-extension:', 'about:', 'view-source:'];

/** Accepts full URLs and bare domains such as `example.com/path`. */
export function normalizeUrl(input: string): string | undefined {
  const text = input.trim();
  if (text === '' || /\s/.test(text)) return undefined;
  if (/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^:/]+:\d/.test(text)) {
    try {
      const url = new URL(text);
      return OPENABLE_SCHEMES.includes(url.protocol) ? url.href : undefined;
    } catch {
      return undefined;
    }
  }
  if (/^(localhost|[\w-]+(\.[\w-]+)+)(:\d+)?(\/|$|\?|#)/i.test(text)) {
    try {
      const scheme = /^(localhost|127\.|\[::1\])/.test(text) ? 'http' : 'https';
      return new URL(`${scheme}://${text}`).href;
    } catch {
      return undefined;
    }
  }
  return undefined;
}
