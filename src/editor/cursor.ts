import { lineId } from '../core/ids';
import { EditorSelection, type EditorState } from '@codemirror/state';
import type { LineRef, Rendered } from '../core/render';
import { showMessage } from './dialogs';
import type { EditorApp } from './state';
import { rewriteSpec } from './ui';

export interface CursorRef {
  ref?: LineRef;
  line: number;
  /** Column after the hidden prefix. */
  col?: number;
}

/** Tab id on the cursor line, or undefined. */
export function cursorTabId(state: EditorState): number | undefined {
  const line = state.doc.lineAt(state.selection.main.head).text;
  const l = lineId(line);
  return l?.id.kind === 'tab' ? l.id.id : undefined;
}

/** What the cursor is on, so it can stay there when the buffer is re-rendered. */
export function cursorRef(state: EditorState): CursorRef {
  const line = state.doc.lineAt(state.selection.main.head);
  const l = lineId(line.text);
  const ref: LineRef | undefined = l && l.id.kind !== 'bookmark' ? { kind: l.id.kind, id: l.id.id } : undefined;
  const col = state.selection.main.head - line.from - (l ? l.end : 0);
  return { ref, line: line.number - 1, col: Math.max(col, 0) };
}

export function lineOf(r: Rendered, at: CursorRef): number {
  const i = at.ref ? r.lines.findIndex((l) => l.kind === at.ref!.kind && l.id === at.ref!.id) : -1;
  return i !== -1 ? i : Math.min(at.line, Math.max(r.lines.length - 1, 0));
}

/** The position `col` characters after the hidden prefix of a line, clamped to the line. */
export function cursorAt(doc: EditorState['doc'], lineIndex: number, col = 0): number {
  const line = doc.line(Math.min(lineIndex + 1, doc.lines));
  const start = line.from + (lineId(line.text)?.end ?? 0);
  return Math.min(start + col, Math.max(line.to - 1, start));
}

export function jumpToLine(app: EditorApp, line: number) {
  const doc = app.view.state.doc;
  app.view.dispatch({ selection: EditorSelection.cursor(cursorAt(doc, Math.min(line, doc.lines - 1))), scrollIntoView: true });
}

/** Replace the buffer with a rewritten version as one undoable edit, keeping the cursor on its line. */
export function rewrite(app: EditorApp, fn: (lines: string[]) => { lines: string[]; message: string }) {
  const view = app.view;
  const before = view.state.doc.toString();
  const { lines, message } = fn(before.split('\n'));
  const text = lines.join('\n');
  if (text !== before) {
    const at = cursorRef(view.state);
    const cursorLine = view.state.doc.lineAt(view.state.selection.main.head).text;
    const prefix = lineId(cursorLine);
    const id = prefix && cursorLine.slice(prefix.start, prefix.end);
    view.dispatch(rewriteSpec(before, text));
    const index = id ? lines.findIndex((l) => l.trimStart().startsWith(id)) : -1;
    view.dispatch({ selection: EditorSelection.cursor(cursorAt(view.state.doc, index === -1 ? Math.min(at.line, lines.length - 1) : index, at.col)) });
  }
  if (message) showMessage(app, message);
}
