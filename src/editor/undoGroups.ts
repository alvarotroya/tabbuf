import { EditorState, StateEffect, StateField, Transaction, type Extension } from '@codemirror/state';
import { type EditorView, ViewPlugin } from '@codemirror/view';
import { getCM } from '@replit/codemirror-vim';

/**
 * One insert is one undo step, as in Vim, and a change (`cw`, `cc`, `s`) is one step with the
 * text it deleted.
 *
 * CodeMirror's history joins typing by time and adjacency, and never after a cursor move. The
 * Vim library moves the cursor between deleting the word and the first typed character, so
 * one `u` after `cw` brought back an empty word. Here every change made in insert mode is
 * marked `input.type.compose`, which the history always joins to the step before; the first
 * one only after a change operator, so `i` and `o` still start a step of their own.
 */

interface Session {
  /** Join the first change too: insert mode was entered by a change operator. */
  joinFirst: boolean;
  changed: boolean;
}

const setSession = StateEffect.define<{ joinFirst: boolean } | null>();

const session = StateField.define<Session | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(setSession)) value = e.value && { joinFirst: e.value.joinFirst, changed: false };
    if (value && tr.docChanged && !value.changed) value = { ...value, changed: true };
    return value;
  },
});

const joinInserts = EditorState.transactionFilter.of((tr) => {
  const s = tr.startState.field(session, false);
  if (!s || !tr.docChanged || tr.annotation(Transaction.addToHistory) === false) return tr;
  if (!s.changed && !s.joinFirst) return tr;
  return {
    changes: tr.changes,
    selection: tr.selection,
    effects: tr.effects,
    scrollIntoView: tr.scrollIntoView,
    annotations: Transaction.userEvent.of('input.type.compose'),
  };
});

/** Follows Vim's mode; must come after `vim()`, whose plugin attaches the adapter. */
const watchInsert = ViewPlugin.define((view: EditorView) => {
  const cm = getCM(view);
  const handler = (e: { mode: string }) => {
    const vim = cm?.state.vim as { lastEditInputState?: { operator?: string } } | undefined;
    const value = e.mode === 'insert' ? { joinFirst: vim?.lastEditInputState?.operator === 'change' } : null;
    const send = () => view.dispatch({ effects: setSession.of(value) });
    // A mode change can be signalled while the editor is updating, when no dispatch is allowed.
    if ((view as unknown as { updateState: number }).updateState === 0) send();
    else queueMicrotask(send);
  };
  cm?.on('vim-mode-change', handler);
  return { destroy: () => cm?.off('vim-mode-change', handler) };
});

export function insertUndoGroups(): Extension {
  return [session, joinInserts, watchInsert];
}
