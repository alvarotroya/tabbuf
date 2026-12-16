export const GROUP_COLORS = [
  'grey',
  'blue',
  'red',
  'yellow',
  'green',
  'pink',
  'purple',
  'cyan',
  'orange',
] as const;

export type GroupColor = (typeof GROUP_COLORS)[number];

export const NO_GROUP = -1;

export interface TabState {
  id: number;
  title: string;
  url: string;
  pinned: boolean;
  active: boolean;
  /** NO_GROUP when the tab is not in a group. */
  groupId: number;
  /** The favicon the browser reports; Firefox shows only this one. */
  favIconUrl?: string;
}

export interface GroupState {
  id: number;
  title: string;
  color: GroupColor;
  collapsed: boolean;
}

/** The tabs of one window, in tab-strip order. */
export interface WindowState {
  windowId: number;
  tabs: TabState[];
  groups: GroupState[];
}

export interface LineError {
  /** 0-based line number in the buffer. */
  line: number;
  message: string;
}
