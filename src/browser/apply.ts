import type { Plan } from '../core/plan';
import { NO_GROUP, type WindowState } from '../core/types';
import { readWindow } from './state';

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

  const before = await readWindow(windowId);
  const activeId = before.tabs.find((t) => t.active)?.id;

  const wanted: { id: number; group?: string }[] = [];
  for (const e of p.entries) {
    const t = e.tab;
    let id: number | undefined;
    if (t.kind === 'existing') id = t.tabId;
    else if (t.kind === 'open') {
      id = (await attempt(`Open ${t.url}`, () => chrome.tabs.create({ windowId, url: t.url, active: false })))?.id;
    } else {
      id = (await attempt('Duplicate tab', () => chrome.tabs.duplicate(t.sourceId)))?.id;
    }
    if (id !== undefined) wanted.push({ id, group: e.group });
  }

  // Close after opening, so the window never runs out of tabs, and before arranging, so
  // closing tabs do not sit inside groups. Only tabs that still exist: one missing id
  // makes Chrome reject the whole batch.
  const live = new Set((await chrome.tabs.query({ windowId })).map((t) => t.id));
  const toClose = p.closeIds.filter((id) => id !== selfTabId && live.has(id));
  if (toClose.length > 0) {
    try {
      await chrome.tabs.remove(toClose);
    } catch {
      for (const id of toClose) await attempt('Close tab', () => chrome.tabs.remove(id));
    }
  }
  for (const n of p.navigate) {
    if (live.has(n.tabId)) await attempt(`Load ${n.url}`, () => chrome.tabs.update(n.tabId, { url: n.url }));
  }

  const groupIds = new Map<string, number>();
  for (const g of p.groups) if (g.existingId !== undefined) groupIds.set(g.key, g.existingId);

  for (let round = 0; round < MAX_ROUNDS; round++) {
    let state = await readWindow(windowId);
    const present = new Map(state.tabs.map((t) => [t.id, t]));
    const targets = wanted.filter((w) => present.has(w.id));

    const ungroup = targets.filter((w) => !w.group && present.get(w.id)!.groupId !== NO_GROUP).map((w) => w.id);
    if (ungroup.length > 0) await attempt('Ungroup tabs', () => chrome.tabs.ungroup(ungroup as [number, ...number[]]));

    await arrange(targets.map((t) => t.id), windowId, attempt);

    const liveGroups = new Set((await chrome.tabGroups.query({ windowId })).map((g) => g.id));
    for (const g of p.groups) {
      const ids = targets.filter((w) => w.group === g.key).map((w) => w.id);
      if (ids.length === 0) continue;
      const tabIds = ids as [number, ...number[]];
      const existing = groupIds.get(g.key);
      const gid = await attempt(`Group "${g.name}"`, () =>
        existing !== undefined && liveGroups.has(existing)
          ? chrome.tabs.group({ groupId: existing, tabIds })
          : chrome.tabs.group({ tabIds, createProperties: { windowId } }),
      );
      if (gid !== undefined) groupIds.set(g.key, gid);
    }

    state = await readWindow(windowId);
    if (matches(state.tabs, targets, groupIds)) break;
    if (round === MAX_ROUNDS - 1) failures.push('Could not fully arrange the tabs. Reload with Ctrl-L to see the result');
  }

  const baseGroups = new Map(base.groups.map((g) => [g.id, g]));
  for (const g of p.groups) {
    const gid = groupIds.get(g.key);
    if (gid === undefined) continue;
    const old = g.existingId === gid ? baseGroups.get(gid) : undefined;
    const props: chrome.tabGroups.UpdateProperties = {};
    if (!old || g.name !== old.title.replace(/\s+/g, ' ').trim()) props.title = g.name;
    if (g.color && g.color !== old?.color) props.color = g.color as chrome.tabGroups.Color;
    if (g.collapsed !== undefined && g.collapsed !== old?.collapsed) props.collapsed = g.collapsed;
    if (Object.keys(props).length === 0) continue;
    await attempt(`Update group "${g.name}"`, async () => {
      if ((await chrome.tabGroups.query({ windowId })).some((x) => x.id === gid)) {
        await chrome.tabGroups.update(gid, props);
      }
    });
  }

  if (activeId !== undefined && !p.closeIds.includes(activeId)) {
    await chrome.tabs.update(activeId, { active: true }).catch(() => undefined);
  }

  if (selfTabId !== undefined && p.closeIds.includes(selfTabId)) {
    await chrome.tabs.remove(selfTabId).catch(() => undefined);
  }
  return { failures };
}

/**
 * Put `ids` in the given order, starting where the first of them is now. Each tab is
 * placed right after the previous one, so tabs that are not in the list (opened since
 * the buffer was rendered, for example) keep their place instead of breaking the indexes.
 */
async function arrange(
  ids: number[],
  windowId: number,
  attempt: <T>(what: string, fn: () => Promise<T>) => Promise<T | undefined>,
) {
  let order = await liveOrder(windowId);
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]!;
    const current = order.indexOf(id);
    if (current === -1) continue;
    const desired =
      i === 0 ? Math.min(...ids.map((x) => order.indexOf(x)).filter((x) => x >= 0)) : order.indexOf(ids[i - 1]!) + 1;
    if (current === desired) continue;
    // `index` is the final position, counted after the tab is taken out.
    const index = current < desired ? desired - 1 : desired;
    if ((await attempt('Move tab', () => chrome.tabs.move(id, { index }))) === undefined) continue;
    order = await liveOrder(windowId);
  }
}

async function liveOrder(windowId: number): Promise<number[]> {
  const tabs = await chrome.tabs.query({ windowId });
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
