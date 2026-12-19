import type { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { Rendered, View } from '../core/render';
import type { WindowState } from '../core/types';
import { DEFAULTS, type Settings } from '../settings';
import type { BookmarkBuffer } from './bookmarks/buffer';

export type Numbers = 'off' | 'absolute' | 'relative';

/**
 * Everything the editor page changes while it runs. One instance is created at startup and
 * passed to every function that reads or changes it.
 */
export class EditorApp {
  readonly isPopup: boolean;
  /** Popup mode: the window named in the page's URL. */
  readonly requestedWindowId: number | undefined;
  readonly dom: { message: HTMLElement; confirm: HTMLElement; confirmBody: HTMLElement; confirmTitle: HTMLElement; help: HTMLElement; editor: HTMLElement };

  /** The window whose tabs are edited. Set during startup. */
  windowId!: number;
  /** Tab mode: the editor's own tab, which is not part of the buffer. */
  selfTabId: number | undefined;
  /** Popup mode: the popup window. */
  popupWindowId: number | undefined;
  /** Tab mode: the tab to return to when the editor closes. */
  fromTabId: number | undefined;

  /** Created by the first reload. */
  view!: EditorView;
  settings: Settings = DEFAULTS;
  numbers: Numbers = 'off';
  mode = 'normal';
  pendingKeys = '';
  statusDom: HTMLElement | undefined;
  busy = false;
  closing = false;
  /** Called once Vim is next idle; see whenVimIdle. */
  idleWaiters = new Set<() => void>();

  /** The state the tab buffer was last rendered from. */
  base!: WindowState;
  rendered!: Rendered;
  /** The tab buffer as rendered in each view; any of them counts as unmodified. */
  renderedTexts: string[] = [];
  /** The view last chosen; the buffer itself decides after an undo, see bufferView. */
  chosenView: View = 'both';
  /** The window changed since the tab buffer was rendered. */
  stale = false;

  /** Which buffer is on screen. The other one keeps its state in `parkedTabs` or `bookmarks.parked`. */
  active: 'tabs' | 'bookmarks' = 'tabs';
  parkedTabs: EditorState | undefined;
  bookmarks!: BookmarkBuffer;

  constructor(search: string, doc: Document) {
    const params = new URLSearchParams(search);
    this.isPopup = params.has('window');
    this.requestedWindowId = Number(params.get('window')) || undefined;
    this.fromTabId = Number(params.get('from')) || undefined;
    const $ = (id: string) => doc.getElementById(id) as HTMLElement;
    this.dom = {
      message: $('message'),
      confirm: $('confirm'),
      confirmBody: $('confirm-body'),
      confirmTitle: $('confirm-title'),
      help: $('help'),
      editor: $('editor'),
    };
  }
}
