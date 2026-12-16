/**
 * The bookmark buffer: Chrome's bookmark tree as indented text, one line per bookmark or
 * folder, and the plan that turns an edited buffer into bookmark API calls.
 *
 *     /b1 Bookmarks bar/
 *         /b7 Work/
 *             /b8 Jira<TAB>https://jira.example.com/
 *         /b9 Weather<TAB>https://weather.example.com/
 *
 * Folders end in `/`; one indent (4 spaces) per level. Lines at depth 0 are the buffer's
 * top folders (Bookmarks bar, Other bookmarks, or the folder the buffer is rooted at) and
 * cannot be changed. Unlike tabs, bookmarks can be renamed. Firefox separators render as
 * `/b<id> ---`.
 */

/** The parts of `chrome.bookmarks.BookmarkTreeNode` that Tabspoon uses. */
export interface BookmarkNode {
  id: string;
  parentId?: string;
  index?: number;
  title: string;
  url?: string;
  dateAdded?: number;
  unmodifiable?: string;
  /** Firefox only. Separators exist only in Firefox. */
  type?: 'bookmark' | 'folder' | 'separator';
  /** Chrome 134+: which top folder this is, such as 'bookmarks-bar'. */
  folderType?: string;
  /** Chrome 134+: stored in the user's account rather than only on this device. */
  syncing?: boolean;
  children?: BookmarkNode[];
}

export interface NodeInfo {
  id: string;
  parentId: string;
  index: number;
  folder: boolean;
  /** A Firefox separator line: can be moved or deleted, not edited. */
  separator: boolean;
  depth: number;
  /** A top line of the buffer: cannot be renamed, moved or deleted. */
  top: boolean;
  /** Set by an administrator: read-only, with everything in it. */
  managed: boolean;
  syncing: boolean;
  title: string;
  url?: string;
  /** Folder names from the top line down to this node's parent. */
  path: string[];
  /** Bookmarks inside a folder, at any depth. */
  count: number;
}

export interface RenderedBookmarks {
  text: string;
  /** Node id of each line. */
  lines: string[];
  /** Titles and URLs as rendered, by id. */
  titles: Map<string, string>;
  urls: Map<string, string>;
  nodes: Map<string, NodeInfo>;
  /** Ids of the depth-0 lines, in order. */
  top: string[];
}

/** What a tab line put into the bookmark buffer stands for. */
export type TabLookup = (id: number) => { title: string; url: string } | undefined;
