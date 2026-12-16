import { NO_GROUP, type GroupColor, type WindowState } from '../core/types';

export async function readWindow(windowId: number): Promise<WindowState> {
  const [tabs, groups] = await Promise.all([
    chrome.tabs.query({ windowId }),
    chrome.tabGroups.query({ windowId }),
  ]);
  tabs.sort((a, b) => a.index - b.index);
  // A group created between the two queries: fetch it rather than render it as unknown.
  const known = new Set(groups.map((g) => g.id));
  for (const id of new Set(tabs.map((t) => t.groupId ?? NO_GROUP))) {
    if (id === NO_GROUP || known.has(id)) continue;
    const g = await chrome.tabGroups.get(id).catch(() => undefined);
    if (g) groups.push(g);
    known.add(id);
  }
  return {
    windowId,
    tabs: tabs.map((t) => ({
      id: t.id!,
      title: t.title ?? '',
      url: t.url || t.pendingUrl || '',
      pinned: t.pinned,
      active: t.active,
      groupId: t.groupId ?? NO_GROUP,
      ...(t.favIconUrl ? { favIconUrl: t.favIconUrl } : {}),
    })),
    groups: groups.map((g) => ({
      id: g.id,
      title: g.title ?? '',
      color: g.color as GroupColor,
      collapsed: g.collapsed,
    })),
  };
}
