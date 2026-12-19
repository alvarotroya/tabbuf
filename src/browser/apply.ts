import { longestIncreasing, type Plan } from '../core/plan';
import { NO_GROUP, type WindowState } from '../core/types';
import { readWindow } from './state';
import { chromeTabs, type TabsApi } from './tabsApi';

export interface ApplyResult {
  failures: string[];
}

const MAX_ROUNDS = 3;

/**
 * Carry out a plan in one window, as computed against `base`.
 *
 * Tabs are opened before any are closed, so the window never runs out of tabs midway;
 * then tabs with a changed URL load it; the manager's own tab, if it is to close, closes at
 * the very end.
 * Chrome adjusts groups when tabs move across them, so ungroup, move and group run in
 * rounds until the window matches the plan. Group properties are only sent when they
 * differ from `base`.
 */
export async function applyPlan(
  p: Plan,
  base: WindowState,
  windowId: number,
  selfTabId?: number,
  api: TabsApi = chromeTabs,
): Promise<ApplyResult> {
  const failures: string[] = [];
  async function attempt<T>(what: string, fn: () => Promise<T>): Promise<T | undefined> {
    try {
      return await fn();
    } catch (e) {
      failures.push(`${what}: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    }
  }

  const before = await readWindow(windowId, api);
  const activeId = before.tabs.find((t) => t.active)?.id;

  const wanted: { id: number; group?: string }[] = [];
  for (const e of p.entries) {
    const t = e.tab;
    let id: number | undefined;
    if (t.kind === 'existing') id = t.tabId;
    else if (t.kind === 'open') {
      id = (await attempt(`Open ${t.url}`, () => api.create({ windowId, url: t.url, active: false })))?.id;
    } else {
      id = (await attempt('Duplicate tab', () => api.duplicate(t.sourceId)))?.id;
    }
    if (id !== undefined) wanted.push({ id, group: e.group });
  }

  // Close after opening, so the window never runs out of tabs, and before arranging, so
  // closing tabs do not sit inside groups. Only tabs that still exist: one missing id
  // makes Chrome reject the whole batch.
  const live = new Set((await api.query(windowId)).map((t) => t.id));
  const toClose = p.closeIds.filter((id) => id !== selfTabId && live.has(id));
  if (toClose.length > 0) {
    try {
      await api.remove(toClose);
    } catch {
      for (const id of toClose) await attempt('Close tab', () => api.remove(id));
    }
  }
  for (const n of p.navigate) {
    if (live.has(n.tabId)) await attempt(`Load ${n.url}`, () => api.update(n.tabId, { url: n.url }));
  }

  const groupIds = new Map<string, number>();
  for (const g of p.groups) if (g.existingId !== undefined) groupIds.set(g.key, g.existingId);

  for (let round = 0; round < MAX_ROUNDS; round++) {
    let state = await readWindow(windowId, api);
    const present = new Map(state.tabs.map((t) => [t.id, t]));
    const targets = wanted.filter((w) => present.has(w.id));

    const ungroup = targets.filter((w) => !w.group && present.get(w.id)!.groupId !== NO_GROUP).map((w) => w.id);
    if (ungroup.length > 0) await attempt('Ungroup tabs', () => api.ungroup(ungroup));

    await arrange(targets.map((t) => t.id), windowId, api, attempt);

    for (const g of p.groups) {
      const tabIds = targets.filter((w) => w.group === g.key).map((w) => w.id);
      if (tabIds.length === 0) continue;
      const existing = groupIds.get(g.key);
      // Checked right before grouping: taking a group's last tab into an earlier group of
      // this loop deletes it.
      const gid = await attempt(`Group "${g.name}"`, async () =>
        existing !== undefined && (await api.groups(windowId)).some((x) => x.id === existing)
          ? api.group({ groupId: existing, tabIds })
          : api.group({ tabIds, createProperties: { windowId } }),
      );
      if (gid !== undefined) groupIds.set(g.key, gid);
    }

    state = await readWindow(windowId, api);
    if (matches(state.tabs, targets, groupIds)) break;
    if (round === MAX_ROUNDS - 1) failures.push('Could not fully arrange the tabs. Reload with Ctrl-L to see the result');
  }

  const baseGroups = new Map(base.groups.map((g) => [g.id, g]));
  for (const g of p.groups) {
    const gid = groupIds.get(g.key);
    if (gid === undefined) continue;
    const old = g.existingId === gid ? baseGroups.get(gid) : undefined;
    const props: { title?: string; color?: string; collapsed?: boolean } = {};
    if (!old || g.name !== old.title.replace(/\s+/g, ' ').trim()) props.title = g.name;
    if (g.color && g.color !== old?.color) props.color = g.color;
    if (g.collapsed !== undefined && g.collapsed !== old?.collapsed) props.collapsed = g.collapsed;
    if (Object.keys(props).length === 0) continue;
    await attempt(`Update group "${g.name}"`, async () => {
      if ((await api.groups(windowId)).some((x) => x.id === gid)) {
        await api.updateGroup(gid, props);
      }
    });
  }

  if (activeId !== undefined && !p.closeIds.includes(activeId)) {
    await api.update(activeId, { active: true }).catch(() => undefined);
  }

  if (selfTabId !== undefined && p.closeIds.includes(selfTabId)) {
    await api.remove(selfTabId).catch(() => undefined);
  }
  return { failures };
}

/**
 * Put `ids` in the given order. The longest run of them that is already in order stays;
 * each other tab is moved right after the one before it in `ids` (the first one: right
 * before the first tab that stays). Tabs that are not in the list (opened since the buffer
 * was rendered, for example) keep their place. Moving the first tab to the end is one move.
 */
async function arrange(
  ids: number[],
  windowId: number,
  api: TabsApi,
  attempt: <T>(what: string, fn: () => Promise<T>) => Promise<T | undefined>,
) {
  let order = await liveOrder(windowId, api);
  const present = ids.filter((id) => order.includes(id));
  const stay = longestIncreasing(present.map((id) => order.indexOf(id)));
  for (let i = 0; i < present.length; i++) {
    if (stay.has(i)) continue;
    const id = present[i]!;
    const rest = order.filter((x) => x !== id);
    // `index` is the final position, counted after the tab is taken out.
    const index = i === 0 ? rest.indexOf(present.find((_, k) => stay.has(k))!) : rest.indexOf(present[i - 1]!) + 1;
    if (order.indexOf(id) === index) continue;
    if ((await attempt('Move tab', () => api.move(id, { index }))) === undefined) {
      order = await liveOrder(windowId, api);
      continue;
    }
    rest.splice(index, 0, id);
    order = rest;
  }
}

async function liveOrder(windowId: number, api: TabsApi): Promise<number[]> {
  const tabs = await api.query(windowId);
  return tabs.sort((a, b) => a.index - b.index).map((t) => t.id!);
}

function matches(
  tabs: { id: number; groupId: number }[],
  targets: { id: number; group?: string }[],
  groupIds: Map<string, number>,
): boolean {
  const byId = new Map(tabs.map((t) => [t.id, t]));
  const ids = new Set(targets.map((t) => t.id));
  const actual = tabs.filter((t) => ids.has(t.id)).map((t) => t.id);
  if (actual.join() !== targets.map((t) => t.id).join()) return false;
  return targets.every((w) => {
    const g = byId.get(w.id)!.groupId;
    return w.group ? g === groupIds.get(w.group) : g === NO_GROUP;
  });
}
