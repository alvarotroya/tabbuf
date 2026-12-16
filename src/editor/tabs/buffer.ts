import { EditorSelection, type EditorState } from '@codemirror/state';
import { EditorView, placeholder } from '@codemirror/view';
import { readWindow } from '../../browser/state';
import { render, viewOf, viewOptions, type View } from '../../core/render';
import { TAB_LINES } from '../../core/ids';
import { switchView } from '../../core/transforms';
import type { WindowState } from '../../core/types';
import { saveSettings } from '../../settings';
import { cursorAt, cursorRef, lineOf, rewrite, type CursorRef } from '../cursor';
import { showMessage } from '../dialogs';
import { makeState, refused } from '../setup';
import type { EditorApp } from '../state';
import { updateBar } from '../status';
import { swapState, watchMode } from '../vim';
import { bufferExtensions, setContext } from './decorations';
import { bufferView, context } from './model';

function createState(app: EditorApp, text: string, cursor: number): EditorState {
  return makeState(app, text, cursor, [
    EditorView.contentAttributes.of({ 'aria-label': 'Tabs buffer' }),
    placeholder('No other tabs in this window. Type a URL on a new line and :w to open it'),
    bufferExtensions(refused(app)),
  ]);
}

/** The target window without the editor's own tab, which is not part of the buffer. */
export async function readTarget(app: EditorApp): Promise<WindowState> {
  const state = await readWindow(app.windowId);
  return app.selfTabId === undefined ? state : { ...state, tabs: state.tabs.filter((t) => t.id !== app.selfTabId) };
}

/**
 * Re-read the window and show it. When the text changes the editor starts a new state,
 * which clears undo: undoing across a re-render would edit the wrong lines.
 */
export async function reload(app: EditorApp, { fresh = false, keepTab }: { fresh?: boolean; keepTab?: number } = {}) {
  if (app.view && app.active !== 'tabs') {
    // The tab buffer is parked; it re-renders when it comes back on screen.
    app.stale = true;
    return;
  }
  const docBefore = app.view?.state.doc;
  const next = await readTarget(app);
  if (!fresh && app.view && app.view.state.doc !== docBefore) {
    // The user edited while the window was being read; keep their edit.
    app.stale = true;
    updateBar(app);
    return;
  }
  let at: CursorRef;
  if (keepTab !== undefined) at = { ref: { kind: 'tab', id: keepTab }, line: 0 };
  else if (app.view) at = cursorRef(app.view.state);
  else {
    const active = app.fromTabId ?? next.tabs.find((t) => t.active)?.id;
    at = { ref: active === undefined ? undefined : { kind: 'tab', id: active }, line: 0 };
  }
  // Keep the view, as switched or undone in the buffer.
  if (app.view && !fresh && app.view.state.doc.length > 0) app.chosenView = bufferView(app);
  app.base = next;
  app.renderedTexts = (['both', 'titles', 'urls'] as const).map((v) => render(app.base, viewOptions(v)).text);
  app.rendered = render(app.base, viewOptions(app.chosenView));
  app.stale = false;
  const line = lineOf(app.rendered, at);

  if (!app.view) {
    app.view = new EditorView({ parent: app.dom.editor, state: createState(app, app.rendered.text, 0) });
    watchMode(app);
  } else if (fresh || app.view.state.doc.toString() !== app.rendered.text) {
    swapState(app, createState(app, app.rendered.text, 0));
  }
  const view = app.view;
  view.dispatch({
    effects: setContext.of(context(app)),
    selection: EditorSelection.cursor(cursorAt(view.state.doc, line, at.ref && keepTab === undefined ? at.col : 0)),
    scrollIntoView: true,
  });
  updateBar(app);
}

const VIEW_MESSAGES: Record<View, string> = {
  both: 'Titles and URLs. Edit a URL and :w to load it',
  titles: 'Titles only (gd shows URLs)',
  urls: 'URLs only: commands and search see only URLs. Titles are shown for reference (gD shows them as text)',
};

/** Switch views as one undoable edit; a field that was edited stays on its line. */
function setView(app: EditorApp, next: View) {
  const from = bufferView(app);
  app.chosenView = next;
  app.rendered = render(app.base, viewOptions(next));
  if (next !== from) rewrite(app, (lines) => ({ lines: switchView(lines, app.rendered, from, next, TAB_LINES), message: '' }));
  app.view.dispatch({ effects: setContext.of(context(app)) });
  updateBar(app);
  showMessage(app, VIEW_MESSAGES[next]);
  const key = app.isPopup ? 'popup' : 'tab';
  const o = viewOptions(next);
  void saveSettings({
    showUrls: { ...app.settings.showUrls, [key]: o.urls },
    showTitles: { ...app.settings.showTitles, [key]: o.titles },
  });
}

/** Turn URLs or titles on or off; turning off the only field shown turns the other on. */
export function setField(app: EditorApp, field: 'urls' | 'titles', on: boolean) {
  const o = viewOptions(bufferView(app));
  const next = { urls: o.urls, titles: o.titles ?? true, [field]: on };
  if (!next.urls && !next.titles) next[field === 'urls' ? 'titles' : 'urls'] = true;
  setView(app, viewOf(next));
}

export function toggleField(app: EditorApp, field: 'urls' | 'titles') {
  setField(app, field, !viewOptions(bufferView(app))[field]);
}
