import { normalizeUrl, parse, type ParsedLine, type PlannerLine } from './parse';
import { displayTitle, type Rendered } from './render';
import { NO_GROUP, type GroupColor, type GroupState, type LineError, type TabState, type WindowState } from './types';

/** A tab in the target order. */
export type TargetTab =
  | { kind: 'existing'; tabId: number; line: number }
  | { kind: 'duplicate'; sourceId: number; line: number }
  | { kind: 'open'; url: string; line: number };

export interface TargetGroup {
  /** Stable key within one plan: `g<id>` for existing groups, `new<line>` for new ones. */
  key: string;
  existingId?: number;
  name: string;
  color?: GroupColor;
  collapsed?: boolean;
  line: number;
}

export interface TargetEntry {
  tab: TargetTab;
  /** Key of the target group, or undefined when ungrouped. */
  group?: string;
}

export type Change =
  | { kind: 'close'; tabId: number; title: string }
  | { kind: 'open'; url: string }
  | { kind: 'duplicate'; title: string }
  | { kind: 'move'; title: string }
  | { kind: 'navigate'; tabId: number; title: string; from: string; to: string }
  | { kind: 'regroup'; title: string; from?: string; to?: string }
  | { kind: 'create-group'; name: string; color?: GroupColor; size: number }
  | { kind: 'rename-group'; from: string; to: string }
  | { kind: 'recolor-group'; name: string; from: GroupColor; to: GroupColor }
  | { kind: 'collapse-group'; name: string; collapsed: boolean }
  | { kind: 'remove-group'; name: string };

export interface Plan {
  entries: TargetEntry[];
  groups: TargetGroup[];
  closeIds: number[];
  /** Existing tabs that load a new URL in place. */
  navigate: { tabId: number; url: string }[];
  changes: Change[];
  /** Edits that have no effect, such as changed tab titles; the buffer is restored after writing. */
  ignored: LineError[];
  /** Notes about lines that were skipped, such as tabs closed since the buffer was rendered. */
  warnings: LineError[];
}

export type PlanResult = { ok: true; plan: Plan } | { ok: false; errors: LineError[] };

export function groupLabel(name: string): string {
  return name || '(unnamed group)';
}

export type RenderedFields = Pick<Rendered, 'titles' | 'urls'> & {
  /** The buffer shows only URLs: a line without a URL field is the tab's URL. */
  urlView?: boolean;
  /** URL of a bookmark whose line was put into the tab buffer without its URL. */
  bookmarkUrl?: (id: string) => string | undefined;
  /** Why the browser will not open a URL in a tab, or undefined when it will. */
  cannotOpen?: (url: string) => string | undefined;
};

/**
 * Compare the buffer with the window state it was rendered from and work out what to do.
 * `rendered` holds the titles and URLs as rendered. Tabs cannot be renamed, so a changed
 * title is ignored; a changed URL makes the tab navigate.
 */
export function plan(
  base: WindowState,
  rendered: RenderedFields,
  lines: PlannerLine[],
  current?: WindowState,
): PlanResult {
  const errors: LineError[] = [];
  const warnings: LineError[] = [];
  const ignored: LineError[] = [];
  const navigate: { tabId: number; url: string }[] = [];
  const baseTabs = new Map(base.tabs.map((t) => [t.id, t]));
  const baseGroups = new Map(base.groups.map((g) => [g.id, g]));
  const liveTabs = current ? new Set(current.tabs.map((t) => t.id)) : undefined;

  const groups: TargetGroup[] = [];
  const entries: TargetEntry[] = [];
  const seenTabs = new Set<number>();
  const seenGroups = new Set<number>();
  const groupSizes = new Map<string, number>();
  let open: TargetGroup | undefined;
  let invalidHeader = false;

  for (const pl of lines) {
    if (pl.kind === 'blank') continue;

    if (pl.kind === 'invalid-header') {
      errors.push({ line: pl.line, message: pl.message });
      // Keep the group boundary, but do not plan tabs that depend on this invalid header.
      open = undefined;
      invalidHeader = true;
      continue;
    }

    if (pl.kind === 'header') {
      invalidHeader = false;
      const existing =
        pl.id !== undefined && baseGroups.has(pl.id) && !seenGroups.has(pl.id) ? pl.id : undefined;
      if (existing !== undefined) seenGroups.add(existing);
      open = {
        key: existing !== undefined ? `g${existing}` : `new${pl.line}`,
        existingId: existing,
        name: pl.name,
        color: pl.color,
        collapsed: pl.collapsed,
        line: pl.line,
      };
      groups.push(open);
      groupSizes.set(open.key, 0);
      continue;
    }

    if (pl.indented && !open) {
      if (!invalidHeader) errors.push({ line: pl.line, message: 'Indented tab has no group header above it' });
      continue;
    }

    let tab: TargetTab;
    if (pl.id !== undefined) {
      const source = baseTabs.get(pl.id);
      if (!source) {
        errors.push({ line: pl.line, message: 'Unknown tab. Reload the buffer with Ctrl-L' });
        continue;
      }
      const renderedTitle = rendered.titles.get(pl.id) ?? displayTitle(source.title, source.url);
      const edit = readTabLine(pl, renderedTitle, rendered.urls.get(pl.id), rendered.urlView);
      if ('message' in edit) {
        errors.push(edit);
        continue;
      }
      if (edit.titleEdited) {
        ignored.push({ line: pl.line, message: `Title edits are ignored: "${pl.title}"` });
      }
      if (liveTabs && !liveTabs.has(pl.id)) {
        warnings.push({ line: pl.line, message: `Skipped "${renderedTitle}": the tab was closed meanwhile` });
        continue;
      }
      const to = edit.url !== undefined && edit.url !== source.url ? edit.url : undefined;
      const refused = to !== undefined ? rendered.cannotOpen?.(to) : undefined;
      if (refused) {
        errors.push({ line: pl.line, message: refused });
        continue;
      }
      if (seenTabs.has(pl.id)) {
        tab = to ? { kind: 'open', url: to, line: pl.line } : { kind: 'duplicate', sourceId: pl.id, line: pl.line };
      } else {
        seenTabs.add(pl.id);
        tab = { kind: 'existing', tabId: pl.id, line: pl.line };
        if (to) navigate.push({ tabId: pl.id, url: to });
      }
    } else {
      // A bookmark line without a typed URL (one with a scheme) opens the bookmark's URL,
      // even when its title looks like a domain.
      const typedUrl = pl.bookmarkId === undefined || pl.text.includes('://');
      const typed = pl.url ?? (typedUrl ? pl.text : (rendered.bookmarkUrl?.(pl.bookmarkId!) ?? pl.text));
      const url = normalizeUrl(typed);
      if (!url) {
        errors.push({ line: pl.line, message: typed ? `"${typed}" is not a URL` : 'A new tab line needs a URL' });
        continue;
      }
      const refused = rendered.cannotOpen?.(url);
      if (refused) {
        errors.push({ line: pl.line, message: refused });
        continue;
      }
      tab = { kind: 'open', url, line: pl.line };
    }

    const group = pl.indented ? open : undefined;
    entries.push({ tab, group: group?.key });
    if (group) groupSizes.set(group.key, (groupSizes.get(group.key) ?? 0) + 1);
  }

  for (const g of groups) {
    if (g.existingId === undefined && groupSizes.get(g.key) === 0) {
      errors.push({ line: g.line, message: 'New group has no tabs. Indent tab lines under it' });
    }
  }

  const ordered = keepGroupsTogether(entries);
  checkPinned(ordered, baseTabs, errors);

  if (errors.length > 0) {
    return { ok: false, errors: errors.sort((a, b) => a.line - b.line) };
  }

  const closeIds = base.tabs
    .filter((t) => !seenTabs.has(t.id) && (!liveTabs || liveTabs.has(t.id)))
    .map((t) => t.id);

  const result: Plan = { entries: ordered, groups, closeIds, navigate, changes: [], warnings, ignored };
  result.changes = describe(base, baseTabs, baseGroups, result, groupSizes, current);
  return { ok: true, plan: result };
}

/**
 * What an edited line of an existing tab asks for. Unchanged fields need no checks, so a
 * tab with an unusual URL never blocks a write.
 * - title and URL: a changed URL navigates; it must be a valid URL.
 * - no URL field: the URL is unchanged, unless the whole text was replaced by a URL.
 * - no URL field in the URL view: the text is the URL; it must be a valid URL.
 */
export function readTabLine(
  pl: Extract<ParsedLine, { kind: 'tab' }>,
  renderedTitle: string,
  renderedUrl: string | undefined,
  urlView = false,
): { url?: string; titleEdited: boolean } | LineError {
  if (pl.url !== undefined) {
    const titleEdited = pl.title !== renderedTitle;
    if (pl.url === renderedUrl || (pl.url === '' && renderedUrl === undefined)) return { titleEdited };
    const url = normalizeUrl(pl.url);
    if (!url) return { line: pl.line, message: pl.url ? `"${pl.url}" is not a URL` : 'The URL is empty' };
    return { url, titleEdited };
  }
  if (pl.title === renderedTitle || pl.title === renderedUrl) return { titleEdited: false };
  if (urlView && renderedUrl !== undefined) {
    const url = normalizeUrl(pl.title);
    return url ? { url, titleEdited: false } : { line: pl.line, message: pl.title ? `"${pl.title}" is not a URL` : 'The URL is empty' };
  }
  const url = /\s/.test(pl.title) ? undefined : normalizeUrl(pl.title);
  return url ? { url, titleEdited: false } : { titleEdited: true };
}

/**
 * Chrome groups are contiguous. An unindented line between tabs of the same group
 * leaves the group, so the group's tabs are gathered where its first tab is.
 */
export function keepGroupsTogether(entries: TargetEntry[]): TargetEntry[] {
  const out: TargetEntry[] = [];
  const placed = new Set<string>();
  for (const e of entries) {
    if (!e.group) out.push(e);
    else if (!placed.has(e.group)) {
      placed.add(e.group);
      out.push(...entries.filter((x) => x.group === e.group));
    }
  }
  return out;
}

function isPinned(tab: TargetTab, baseTabs: Map<number, TabState>): boolean {
  if (tab.kind === 'existing') return baseTabs.get(tab.tabId)?.pinned ?? false;
  if (tab.kind === 'duplicate') return baseTabs.get(tab.sourceId)?.pinned ?? false;
  return false;
}

function checkPinned(entries: TargetEntry[], baseTabs: Map<number, TabState>, errors: LineError[]) {
  let seenUnpinned = false;
  for (const e of entries) {
    const pinned = isPinned(e.tab, baseTabs);
    if (!pinned) {
      seenUnpinned = true;
      continue;
    }
    if (e.group) errors.push({ line: e.tab.line, message: 'Pinned tabs cannot be in a group' });
    else if (seenUnpinned) {
      errors.push({ line: e.tab.line, message: 'Pinned tabs must stay above unpinned tabs' });
    }
  }
}

function describe(
  base: WindowState,
  baseTabs: Map<number, TabState>,
  baseGroups: Map<number, GroupState>,
  p: Plan,
  groupSizes: Map<string, number>,
  current?: WindowState,
): Change[] {
  const changes: Change[] = [];
  const title = (id: number) => {
    const t = baseTabs.get(id);
    return t ? displayTitle(t.title, t.url) : String(id);
  };
  const targetGroups = new Map(p.groups.map((g) => [g.key, g]));
  const groupName = (key: string | undefined): string | undefined => {
    if (!key) return undefined;
    return groupLabel(targetGroups.get(key)?.name ?? '');
  };
  const baseGroupName = (id: number): string | undefined =>
    id === NO_GROUP ? undefined : groupLabel(baseGroups.get(id)?.title ?? '');

  for (const id of p.closeIds) changes.push({ kind: 'close', tabId: id, title: title(id) });

  const liveUrls = new Map((current ?? base).tabs.map((t) => [t.id, t.url]));
  for (const n of p.navigate) {
    const from = liveUrls.get(n.tabId) ?? baseTabs.get(n.tabId)?.url ?? '';
    changes.push({ kind: 'navigate', tabId: n.tabId, title: title(n.tabId), from, to: n.url });
  }

  for (const g of p.groups) {
    const size = groupSizes.get(g.key) ?? 0;
    if (g.existingId === undefined) {
      changes.push({ kind: 'create-group', name: groupLabel(g.name), color: g.color, size });
      continue;
    }
    const old = baseGroups.get(g.existingId)!;
    if (size === 0) {
      changes.push({ kind: 'remove-group', name: groupLabel(old.title) });
      continue;
    }
    if (g.name !== old.title.replace(/\s+/g, ' ').trim()) {
      changes.push({ kind: 'rename-group', from: groupLabel(old.title), to: groupLabel(g.name) });
    }
    if (g.color && g.color !== old.color) {
      changes.push({ kind: 'recolor-group', name: groupLabel(g.name), from: old.color, to: g.color });
    }
    if (g.collapsed !== undefined && g.collapsed !== old.collapsed) {
      changes.push({ kind: 'collapse-group', name: groupLabel(g.name), collapsed: g.collapsed });
    }
  }
  const kept = new Set(p.groups.map((g) => g.existingId).filter((id) => id !== undefined));
  for (const g of base.groups) {
    if (!kept.has(g.id)) changes.push({ kind: 'remove-group', name: groupLabel(g.title) });
  }

  for (const e of p.entries) {
    if (e.tab.kind === 'open') changes.push({ kind: 'open', url: e.tab.url });
    if (e.tab.kind === 'duplicate') changes.push({ kind: 'duplicate', title: title(e.tab.sourceId) });
  }

  // Moves: existing tabs that are not part of the longest run that kept its relative order.
  const order = base.tabs.map((t) => t.id);
  const position = new Map(order.map((id, i) => [id, i]));
  const kept_ = p.entries.flatMap((e) => (e.tab.kind === 'existing' ? [e.tab.tabId] : []));
  const stay = longestIncreasing(kept_.map((id) => position.get(id)!));
  kept_.forEach((id, i) => {
    if (!stay.has(i)) changes.push({ kind: 'move', title: title(id) });
  });

  for (const e of p.entries) {
    if (e.tab.kind !== 'existing') continue;
    const before = baseTabs.get(e.tab.tabId)!.groupId;
    const beforeKey = before === NO_GROUP ? undefined : `g${before}`;
    if (beforeKey !== e.group) {
      changes.push({
        kind: 'regroup',
        title: title(e.tab.tabId),
        from: baseGroupName(before),
        to: groupName(e.group),
      });
    }
  }
  return changes;
}

/** Indexes (into `values`) of one longest strictly increasing subsequence. */
export function longestIncreasing(values: number[]): Set<number> {
  const tails: number[] = [];
  const prev: number[] = new Array(values.length).fill(-1);
  values.forEach((v, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (values[tails[mid]!]! < v) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1]!;
    tails[lo] = i;
  });
  const result = new Set<number>();
  let k = tails.length ? tails[tails.length - 1]! : -1;
  while (k >= 0) {
    result.add(k);
    k = prev[k]!;
  }
  return result;
}

export function hasChanges(p: Plan): boolean {
  return p.changes.length > 0;
}

const SIMPLE: Change['kind'][] = ['move', 'regroup', 'create-group', 'rename-group', 'recolor-group', 'collapse-group', 'remove-group'];

/** Whether every change only rearranges tabs or edits groups: nothing closes, opens or loads. */
export function isSimple(p: Plan): boolean {
  return p.warnings.length === 0 && p.changes.every((c) => SIMPLE.includes(c.kind));
}

/** Parse and plan a buffer; parse errors and plan errors are reported together. */
export function planBuffer(
  base: WindowState,
  rendered: RenderedFields,
  text: string,
  current?: WindowState,
): PlanResult {
  const parsed = parse(text);
  return plan(base, rendered, parsed.lines, current);
}

/**
 * Whether the window was rearranged since `base` in a way that writing the buffer would
 * undo: order, pinning or grouping of tabs present in both, or group names, colours or
 * collapsed state. Tabs opened or closed meanwhile do not count; titles and URLs neither.
 */
export function rearrangedSince(base: WindowState, current: WindowState): boolean {
  const now = new Map(current.tabs.map((t) => [t.id, t]));
  const shared = base.tabs.filter((t) => now.has(t.id));
  const sharedIds = new Set(shared.map((t) => t.id));
  const currentOrder = current.tabs.filter((t) => sharedIds.has(t.id)).map((t) => t.id);
  if (currentOrder.join() !== shared.map((t) => t.id).join()) return true;
  for (const t of shared) {
    const c = now.get(t.id)!;
    if (c.pinned !== t.pinned || c.groupId !== t.groupId) return true;
  }
  const groupsNow = new Map(current.groups.map((g) => [g.id, g]));
  return base.groups.some((g) => {
    const c = groupsNow.get(g.id);
    return c !== undefined && (c.title !== g.title || c.color !== g.color || c.collapsed !== g.collapsed);
  });
}
