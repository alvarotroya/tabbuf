import { codeFolding, foldAll, foldEffect, foldService, foldable, foldedRanges, toggleFold, unfoldAll, unfoldEffect, foldCode, unfoldCode } from '@codemirror/language';
import type { EditorState, Extension, StateEffect } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

const indentOf = (text: string) => text.length - text.trimStart().length;

/**
 * Folds by indentation: a line followed by more indented lines (a folder, a tab group
 * header) folds them. Moving the cursor into a fold, as a search does, opens it.
 */
export function folding(): Extension {
  return [
    foldService.of((state, from) => {
      const line = state.doc.lineAt(from);
      if (line.text.trim() === '') return null;
      const indent = indentOf(line.text);
      let last = line.number;
      for (let n = line.number + 1; n <= state.doc.lines; n++) {
        const text = state.doc.line(n).text;
        if (text.trim() === '' || indentOf(text) <= indent) break;
        last = n;
      }
      return last > line.number ? { from: line.to, to: state.doc.line(last).to } : null;
    }),
    codeFolding({
      preparePlaceholder: (state, range) => state.doc.lineAt(range.to).number - state.doc.lineAt(range.from).number,
      placeholderDOM: (_view, onclick, lines: number) => {
        const span = document.createElement('span');
        span.className = 'tb-fold';
        span.textContent = `··· ${lines} line${lines === 1 ? '' : 's'}`;
        span.title = 'za opens';
        span.onclick = onclick;
        return span;
      },
    }),
    EditorView.updateListener.of((u) => {
      if (!u.selectionSet) return;
      const head = u.state.selection.main.head;
      const effects: StateEffect<unknown>[] = [];
      foldedRanges(u.state).between(head, head, (from, to) => {
        if (head > from && head <= to) effects.push(unfoldEffect.of({ from, to }));
      });
      if (effects.length) queueMicrotask(() => u.view.dispatch({ effects }));
    }),
  ];
}

/** The last line (0-based) hidden by a closed fold that starts on `line`, or `line`. */
export function foldedEnd(state: EditorState, line: number): number {
  if (line + 1 > state.doc.lines) return line;
  const end = state.doc.line(line + 1).to;
  let last = line;
  foldedRanges(state).between(end, end, (from, to) => {
    if (from === end) last = Math.max(last, state.doc.lineAt(to).number - 1);
  });
  return last;
}

/** Vim's fold keys on the line under the cursor. */
export const foldCommands = {
  za: (view: EditorView) => toggleFold(view),
  zo: (view: EditorView) => unfoldCode(view),
  zc: (view: EditorView) => foldCode(view),
  zR: (view: EditorView) => unfoldAll(view),
  zM: (view: EditorView) => foldAll(view),
};

/** Fold the lines that `pick` selects, by 1-based line number. */
export function foldLines(state: EditorState, pick: (text: string) => boolean): StateEffect<unknown>[] {
  const effects: StateEffect<unknown>[] = [];
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    if (!pick(line.text)) continue;
    const range = foldable(state, line.from, line.to);
    if (range) effects.push(foldEffect.of(range));
  }
  return effects;
}

/** The text of each line that starts a closed fold, to fold the same lines after a reload. */
export function foldedLines(state: EditorState): Set<string> {
  const out = new Set<string>();
  foldedRanges(state).between(0, state.doc.length, (from) => {
    out.add(state.doc.lineAt(from).text);
  });
  return out;
}
