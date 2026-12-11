import { NO_GROUP, type GroupState, type WindowState } from './types';

export const INDENT = '    ';

export type LineRef = { kind: 'tab'; id: number } | { kind: 'group'; id: number };

export interface Rendered {
  text: string;
  /** What each line was rendered from, by 0-based line number. */
  lines: LineRef[];
  /** Tab titles exactly as rendered, to detect edits on write. */
  titles: Map<number, string>;
}

/** Titles may contain line breaks or be empty; neither fits a buffer line. */
export function displayTitle(title: string, url: string): string {
  const flat = title.replace(/\s+/g, ' ').trim();
  return flat || url || '(untitled)';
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

export function render(state: WindowState): Rendered {
  const groups = new Map(state.groups.map((g) => [g.id, g]));
  const out: string[] = [];
  const lines: LineRef[] = [];
  const titles = new Map<number, string>();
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
    titles.set(tab.id, title);
    const indent = tab.groupId === NO_GROUP ? '' : INDENT;
    out.push(indent + tabIdPrefix(tab.id) + title);
    lines.push({ kind: 'tab', id: tab.id });
  }

  return { text: out.join('\n'), lines, titles };
}
