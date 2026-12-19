/**
 * The `chrome.tabs` and `chrome.tabGroups` calls that read and change a window. Planning is
 * applied through this interface, so unit tests can pass a fake window (tests/unit/fakes.ts).
 */
export interface TabInfo {
  id?: number;
  index: number;
  windowId: number;
  groupId: number;
  pinned: boolean;
  active: boolean;
  title?: string;
  url?: string;
  pendingUrl?: string;
  favIconUrl?: string;
}

export interface GroupInfo {
  id: number;
  windowId: number;
  title?: string;
  color: string;
  collapsed: boolean;
}

export interface TabsApi {
  /** The window's tabs, in any order. */
  query(windowId: number): Promise<TabInfo[]>;
  create(props: { windowId: number; url: string; active: boolean }): Promise<{ id?: number }>;
  duplicate(tabId: number): Promise<{ id?: number } | undefined>;
  remove(tabIds: number | number[]): Promise<void>;
  update(tabId: number, props: { url?: string; active?: boolean }): Promise<unknown>;
  /** `index` is the tab's final position, counted after it is taken out. */
  move(tabId: number, props: { index: number }): Promise<unknown>;
  group(options: { groupId?: number; tabIds: number[]; createProperties?: { windowId: number } }): Promise<number>;
  ungroup(tabIds: number[]): Promise<void>;
  groups(windowId: number): Promise<GroupInfo[]>;
  getGroup(groupId: number): Promise<GroupInfo>;
  updateGroup(groupId: number, props: { title?: string; color?: string; collapsed?: boolean }): Promise<unknown>;
}

/** The real browser. */
export const chromeTabs: TabsApi = {
  query: (windowId) => chrome.tabs.query({ windowId }) as Promise<TabInfo[]>,
  create: (props) => chrome.tabs.create(props),
  duplicate: (tabId) => chrome.tabs.duplicate(tabId),
  remove: (tabIds) => chrome.tabs.remove(tabIds as number[]),
  update: (tabId, props) => chrome.tabs.update(tabId, props),
  move: (tabId, props) => chrome.tabs.move(tabId, props),
  group: (options) => chrome.tabs.group(options as chrome.tabs.GroupOptions),
  ungroup: (tabIds) => chrome.tabs.ungroup(tabIds as [number, ...number[]]),
  groups: (windowId) => chrome.tabGroups.query({ windowId }) as Promise<GroupInfo[]>,
  getGroup: (groupId) => chrome.tabGroups.get(groupId) as Promise<GroupInfo>,
  updateGroup: (groupId, props) => chrome.tabGroups.update(groupId, props as chrome.tabGroups.UpdateProperties),
};
