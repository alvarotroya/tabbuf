import { NO_GROUP, type GroupState, type WindowState } from './types';

export const INDENT = '    ';

/** Separates a tab's title from its URL on a buffer line. */
export const URL_SEP = '\t';

export type LineRef = { kind: 'tab'; id: number } | { kind: 'group'; id: number };

export interface RenderOptions {
  /** Show each tab's URL as text after its title. */
  urls: boolean;
  /** Show titles; when false (and `urls` is true) a line is just its URL. Default true. */
  titles?: boolean;
}

/** Which fields tab lines show: both, titles only, or URLs only. */
export type View = 'both' | 'titles' | 'urls';

export function viewOf(o: RenderOptions): View {
  if (o.titles === false && o.urls) return 'urls';
  return o.urls ? 'both' : 'titles';
}

export function viewOptions(v: View): RenderOptions {
  return { urls: v !== 'titles', titles: v !== 'urls' };
}

export interface Rendered {
  text: string;
  /** What each line was rendered from, by 0-based line number. */
  lines: LineRef[];
  /** Tab titles exactly as rendered, to detect edits on write. */
  titles: Map<number, string>;
  /** Tab URLs as rendered, to detect edits on write. */
  urls: Map<number, string>;
}

/** Titles may contain line breaks, tabs or be empty; none of these fits a buffer line. */
export function displayTitle(title: string, url: string): string {
  const flat = title.replace(/\s+/g, ' ').trim();
  return flat || url || '(untitled)';
}

/** URLs never contain whitespace, but `data:` URLs can be huge; such tabs show no URL. */
export function displayUrl(url: string): string | undefined {
  if (url === '' || /\s/.test(url) || url.length > 2000) return undefined;
  return url;
}

export function headerText(group: Pick<GroupState, 'title' | 'color' | 'collapsed'>): string {
  const name = group.title.replace(/\s+/g, ' ').trim();
  const attrs = group.collapsed ? `${group.color}, collapsed` : group.color;
  return name ? `## ${name} (${attrs})` : `## (${attrs})`;
}

export function tabIdPrefix(id: number): string {
  return `/${id} `;
}

export function groupIdPrefix(id: number): string {
  return `/g${id} `;
}

/** A tab line's text after the hidden id. */
export function tabText(title: string, url: string | undefined, view: View = url === undefined ? 'titles' : 'both'): string {
  if (url === undefined || view === 'titles') return title;
  return view === 'urls' ? url : title + URL_SEP + url;
}

export function render(state: WindowState, options: RenderOptions = { urls: true }): Rendered {
  const groups = new Map(state.groups.map((g) => [g.id, g]));
  const out: string[] = [];
  const lines: LineRef[] = [];
  const titles = new Map<number, string>();
  const urls = new Map<number, string>();
  let currentGroup = NO_GROUP;

  for (const tab of state.tabs) {
    if (tab.groupId !== NO_GROUP && tab.groupId !== currentGroup) {
      const group = groups.get(tab.groupId) ?? {
        title: '',
        color: 'grey' as const,
        collapsed: false,
      };
      out.push(groupIdPrefix(tab.groupId) + headerText(group));
      lines.push({ kind: 'group', id: tab.groupId });
    }
    currentGroup = tab.groupId;
    const title = displayTitle(tab.title, tab.url);
    const url = displayUrl(tab.url);
    titles.set(tab.id, title);
    if (url !== undefined) urls.set(tab.id, url);
    const indent = tab.groupId === NO_GROUP ? '' : INDENT;
    out.push(indent + tabIdPrefix(tab.id) + tabText(title, url, viewOf(options)));
    lines.push({ kind: 'tab', id: tab.id });
  }

  return { text: out.join('\n'), lines, titles, urls };
}
