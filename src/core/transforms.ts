/**
 * Buffer rewrites behind :sort, :groupby and :dedup. They only change text; as with any
 * other edit, nothing happens to the tabs until the buffer is written.
 */

import { INDENT } from './render';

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
    header: HEADER.test(raw),
    blank: m[2] === undefined && text === '',
  };
}

/** The URL a line stands for: its tab's URL, or the text of a new line. */
function urlOf(line: Line, lookup: Lookup): string {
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
    if (options.key === 'title') return l.text;
    const url = urlOf(l, lookup);
    return options.key === 'url' ? url.replace(/^https?:\/\/(www\.)?/, '') : `${domainOf(url) ?? '~'} ${l.text}`;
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
    const tab = lookup(l.id);
    if (!tab?.url) continue;
    const key = duplicateKey(tab.url);
    groups.set(key, [...(groups.get(key) ?? []), i]);
  }
  const drop = new Set<number>();
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const rank = (i: number) => {
      const tab = lookup(split(lines[i]!).id!)!;
      return tab.pinned ? 0 : tab.active ? 1 : 2;
    };
    const keep = [...members].sort((a, b) => rank(a) - rank(b) || a - b)[0]!;
    members.forEach((i) => i !== keep && drop.add(i));
  }
  return { lines: lines.filter((_, i) => !drop.has(i)), removed: drop.size };
}
