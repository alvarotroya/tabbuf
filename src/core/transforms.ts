/**
 * Buffer rewrites behind :sort, :groupby, :dedup, :cleanurls and the URL toggle. They only change text; as with any
 * other edit, nothing happens to the tabs until the buffer is written.
 */

import type { IdLines } from './ids';
import { normalizeUrl, splitUrl } from './parse';
import { INDENT, URL_SEP, tabText, type View } from './render';

const TAB_LINE = /^(\s*)(?:\/(\d+) )?(.*)$/;
const HEADER = /^\s*(?:\/g\d+ )?##/;

export interface TabInfo {
  url: string;
  pinned: boolean;
  active: boolean;
}

/** Looks up a tab by its id; new lines have no id. */
export type Lookup = (id: number) => TabInfo | undefined;

interface Line {
  raw: string;
  indent: string;
  id?: number;
  text: string;
  title: string;
  /** The URL typed on the line, if it has a URL field. */
  url?: string;
  header: boolean;
  blank: boolean;
}

function split(raw: string): Line {
  const m = TAB_LINE.exec(raw)!;
  const text = (m[3] ?? '').trim();
  return {
    raw,
    indent: m[1] ?? '',
    id: m[2] === undefined ? undefined : Number(m[2]),
    text,
    ...splitUrl(m[3] ?? ''),
    header: HEADER.test(raw),
    blank: m[2] === undefined && text === '',
  };
}

/** The URL a line stands for: the URL on the line, else its tab's URL, else the text of a new line. */
function urlOf(line: Line, lookup: Lookup): string {
  if (line.url) return line.url;
  return line.id !== undefined ? (lookup(line.id)?.url ?? '') : line.text;
}

export function domainOf(url: string): string | undefined {
  try {
    const u = new URL(/^[a-z][\w+.-]*:/i.test(url) ? url : `https://${url}`);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
    return u.hostname.replace(/^www\./, '') || undefined;
  } catch {
    return undefined;
  }
}

export type SortKey = 'title' | 'url' | 'domain';

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/**
 * Sort tab lines in `[from, to]` (0-based, inclusive). Headers, blank lines and pinned tabs
 * stay where they are; each run of tab lines with the same indentation between them is
 * sorted on its own, so tabs never change group.
 */
export function sortLines(
  lines: string[],
  from: number,
  to: number,
  options: { key: SortKey; reverse: boolean },
  lookup: Lookup,
): string[] {
  const out = [...lines];
  const keyOf = (l: Line): string => {
    if (options.key === 'title') return l.title;
    const url = urlOf(l, lookup);
    return options.key === 'url' ? url.replace(/^https?:\/\/(www\.)?/, '') : `${domainOf(url) ?? '~'} ${l.title}`;
  };

  let run: number[] = [];
  const flush = () => {
    if (run.length > 1) {
      const sorted = run
        .map((i) => split(out[i]!))
        .map((l, n) => ({ l, n, key: keyOf(l) }))
        .sort((a, b) => collator.compare(a.key, b.key) * (options.reverse ? -1 : 1) || a.n - b.n)
        .map((x) => x.l.raw);
      run.forEach((i, n) => (out[i] = sorted[n]!));
    }
    run = [];
  };

  let indent: string | undefined;
  for (let i = from; i <= to && i < out.length; i++) {
    const l = split(out[i]!);
    const pinned = l.id !== undefined && lookup(l.id)?.pinned;
    if (l.header || l.blank || pinned || (indent !== undefined && (l.indent !== '') !== (indent !== ''))) {
      flush();
      indent = undefined;
      if (l.header || l.blank || pinned) continue;
    }
    indent = l.indent;
    run.push(i);
  }
  flush();
  return out;
}

/**
 * Put ungrouped tabs that share a domain into one group per domain. A domain needs at
 * least two tabs, or a group of that name already in the buffer. Pinned tabs and tabs
 * already in a group are left alone.
 */
export function groupByDomain(lines: string[], lookup: Lookup): { lines: string[]; groups: number } {
  const parsed = lines.map(split);
  const headerNames = new Map<string, number>();
  parsed.forEach((l, i) => {
    if (!l.header) return;
    const name = l.raw.replace(/^\s*(?:\/g\d+ )?##/, '').replace(/\([^()]*\)\s*$/, '').trim();
    if (!headerNames.has(name)) headerNames.set(name, i);
  });

  const byDomain = new Map<string, number[]>();
  parsed.forEach((l, i) => {
    if (l.header || l.blank || l.indent !== '') return;
    if (l.id !== undefined && lookup(l.id)?.pinned) return;
    const domain = domainOf(urlOf(l, lookup));
    if (!domain) return;
    byDomain.set(domain, [...(byDomain.get(domain) ?? []), i]);
  });

  const moved = new Set<number>();
  const intoExisting = new Map<number, number[]>(); // header line -> tab lines
  const newGroups = new Map<number, { domain: string; members: number[] }>(); // first line -> group
  for (const [domain, members] of byDomain) {
    const header = headerNames.get(domain);
    if (header !== undefined) {
      intoExisting.set(header, members);
      members.forEach((i) => moved.add(i));
    } else if (members.length >= 2) {
      newGroups.set(members[0]!, { domain, members });
      members.forEach((i) => moved.add(i));
    }
  }
  if (moved.size === 0) return { lines, groups: 0 };

  const out: string[] = [];
  const indented = (i: number) => INDENT + lines[i]!.trimStart();
  for (let i = 0; i < lines.length; i++) {
    const group = newGroups.get(i);
    if (group) {
      out.push(`## ${group.domain}`);
      group.members.forEach((m) => out.push(indented(m)));
      continue;
    }
    if (moved.has(i)) continue;
    out.push(lines[i]!);
    const extra = intoExisting.get(i);
    if (extra) {
      // Add after the group's current tabs.
      while (i + 1 < lines.length && parsed[i + 1]!.indent !== '' && !parsed[i + 1]!.header) out.push(lines[++i]!);
      extra.forEach((m) => out.push(indented(m)));
    }
  }
  return { lines: out, groups: newGroups.size + intoExisting.size };
}

/** Normalised URL for duplicate detection: the fragment does not count. */
export function duplicateKey(url: string): string {
  return url.replace(/#.*$/, '');
}

/**
 * Delete lines in `[from, to]` whose tab URL also appears on another tab line in that
 * range. Of each set of duplicates the pinned tab stays, else the active one, else the
 * first.
 */
export function dedupLines(
  lines: string[],
  from: number,
  to: number,
  lookup: Lookup,
): { lines: string[]; removed: number } {
  const groups = new Map<string, number[]>();
  for (let i = from; i <= to && i < lines.length; i++) {
    const l = split(lines[i]!);
    if (l.id === undefined) continue;
    const url = urlOf(l, lookup);
    if (!url) continue;
    const key = duplicateKey(url);
    groups.set(key, [...(groups.get(key) ?? []), i]);
  }
  const drop = new Set<number>();
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const rank = (i: number) => {
      const tab = lookup(split(lines[i]!).id!);
      return tab?.pinned ? 0 : tab?.active ? 1 : 2;
    };
    const keep = [...members].sort((a, b) => rank(a) - rank(b) || a - b)[0]!;
    members.forEach((i) => i !== keep && drop.add(i));
  }
  return { lines: lines.filter((_, i) => !drop.has(i)), removed: drop.size };
}

/** Titles and URLs as rendered, to tell edited fields from unedited ones. */
export interface Fields<K> {
  titles: Map<K, string>;
  urls: Map<K, string>;
}

/**
 * The view the buffer is in, read from its unedited tab lines, so it follows undo. Lines
 * whose title and URL are the same say nothing; `fallback` is used when no line decides.
 */
export function detectView<K>(lines: string[], f: Fields<K>, fallback: View, ids: IdLines<K>): View {
  for (const raw of lines) {
    const m = ids.pattern.exec(raw);
    if (!m) continue;
    const id = ids.key(m[2]!);
    const title = f.titles.get(id);
    const url = f.urls.get(id);
    if (url === undefined || url === title) continue;
    const text = m[3]!;
    const at = text.lastIndexOf(URL_SEP);
    if (at !== -1) {
      if (text.slice(0, at).trim() === title && text.slice(at + 1).trim() === url) return 'both';
    } else if (text.trim() === url) return 'urls';
    else if (text.trim() === title) return 'titles';
  }
  return fallback;
}

/** A tab line's title and URL, read as `view` renders them; missing fields come from `f`. */
export function lineFields<K>(text: string, id: K, f: Fields<K>, view: View): { title: string; url?: string } {
  const at = text.lastIndexOf(URL_SEP);
  if (at !== -1) return { title: text.slice(0, at).trim(), url: text.slice(at + 1).trim() };
  const title = f.titles.get(id) ?? '';
  const url = f.urls.get(id);
  if (view === 'urls' && url !== undefined) return { title, url: text.trim() };
  return { title: text.trim(), url };
}

/**
 * Rewrite existing tab lines from one view to another. A field that was edited stays on the
 * line even when the new view hides it, so no edit is lost.
 */
export function switchView<K>(
  lines: string[],
  f: Fields<K>,
  from: View,
  to: View,
  ids: IdLines<K>,
): string[] {
  return lines.map((raw) => {
    const m = ids.pattern.exec(raw);
    if (!m) return raw;
    const id = ids.key(m[2]!);
    const { title, url } = lineFields(m[3]!, id, f, from);
    const titleEdited = title !== f.titles.get(id);
    const urlEdited = url !== f.urls.get(id);
    let view = to;
    if (to === 'titles' && urlEdited) view = 'both';
    if (to === 'urls' && titleEdited) view = 'both';
    return m[1] + tabText(title, url === '' ? undefined : url, url === undefined ? 'titles' : view);
  });
}

const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|gbraid|wbraid|msclkid|mc_cid|mc_eid|igshid|yclid|_hsenc|_hsmi|mkt_tok|ref_src)$/i;

/** A URL without tracking parameters, or undefined when there were none. */
export function cleanUrl(url: string): string | undefined {
  let u: URL;
  try {
    u = new URL(normalizeUrl(url) ?? url);
  } catch {
    return undefined;
  }
  // Filter the raw query, so the parameters that stay keep their exact encoding.
  const params = u.search.slice(1).split('&');
  const keep = params.filter((p) => !TRACKING.test(decodeName(p.split('=')[0]!)));
  if (u.search === '' || keep.length === params.length) return undefined;
  u.search = keep.join('&');
  return u.href;
}

function decodeName(name: string): string {
  try {
    return decodeURIComponent(name.replace(/\+/g, ' '));
  } catch {
    return name;
  }
}

/**
 * Remove tracking parameters from the URLs in `[from, to]`. A changed line gets its new URL
 * as text, even when URLs are hidden, so the edit is visible before writing.
 */
export function cleanUrls(
  lines: string[],
  from: number,
  to: number,
  lookup: Lookup,
  view: View = 'both',
): { lines: string[]; changed: number } {
  let changed = 0;
  const out = lines.map((raw, i) => {
    if (i < from || i > to) return raw;
    const l = split(raw);
    if (l.header || l.blank) return raw;
    const url = view === 'urls' && l.id !== undefined && l.url === undefined ? l.text : urlOf(l, lookup);
    const clean = cleanUrl(url);
    if (!clean) return raw;
    changed++;
    const prefix = l.id !== undefined ? `${l.indent}/${l.id} ` : l.indent;
    if (l.url === undefined && (l.id === undefined || view === 'urls')) return prefix + clean;
    return prefix + l.title + URL_SEP + clean;
  });
  return { lines: out, changed };
}

/**
 * A Vim line address for :m and :t, as the number of lines above the insertion point:
 * `0`, `N`, `.`, `$`, each optionally followed by `+n` / `-n`; a bare `+n` / `-n` is relative
 * to the cursor. `current` is the cursor line, 0-based; `count` the number of lines.
 */
export function parseAddress(arg: string, current: number, count: number): number | undefined {
  const m = /^\s*(\d+|\.|\$)?((?:\s*[+-]\s*\d*)*)\s*$/.exec(arg);
  if (!m || (m[1] === undefined && m[2] === '')) return undefined;
  let line = m[1] === undefined || m[1] === '.' ? current + 1 : m[1] === '$' ? count : Number(m[1]);
  for (const [, sign, n] of (m[2] ?? '').matchAll(/([+-])\s*(\d*)/g)) line += (sign === '+' ? 1 : -1) * (n === '' ? 1 : Number(n));
  return line >= 0 && line <= count ? line : undefined;
}

/**
 * :m and :t. Move or copy lines `from`..`to` (0-based) below the first `address` lines.
 * Copying a tab line duplicates the tab on write.
 */
export function moveLines(lines: string[], from: number, to: number, address: number, copy: boolean): string[] | string {
  const block = lines.slice(from, to + 1);
  if (copy) return [...lines.slice(0, address), ...block, ...lines.slice(address)];
  if (address > from && address <= to) return 'E134: Cannot move a range of lines into itself';
  if (address <= from) return [...lines.slice(0, address), ...block, ...lines.slice(address, from), ...lines.slice(to + 1)];
  return [...lines.slice(0, from), ...lines.slice(to + 1, address), ...block, ...lines.slice(address)];
}
