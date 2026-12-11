/** Session-storage key for the editor popup window. */
export const POPUP_KEY = 'popup';

export interface PopupInfo {
  /** The popup window. */
  windowId: number;
  /** The window whose tabs it edits. */
  target: number;
}

export type PopupMessage = { type: 'toggle' } | { type: 'retarget'; target: number };
