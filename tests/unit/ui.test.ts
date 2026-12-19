import { history, undo } from '@codemirror/commands';
import { EditorState, type Transaction, type TransactionSpec } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import type { Change, Plan } from '../../src/core/plan';
import {
  MANY_PAGES,
  appliedMessage,
  changeSections,
  confirmAnswer,
  dialogHandles,
  failureMessage,
  fitTitleWidth,
  helpCloses,
  rewriteSpec,
  reasonText,
  scrollAmount,
  uncaughtMessage,
} from '../../src/editor/ui';

function planOf(changes: Change[], extra: Partial<Plan> = {}): Plan {
  return {
    entries: [{ tab: { kind: 'existing', tabId: 1, line: 0 } }],
    groups: [],
    closeIds: [],
    navigate: [],
    changes,
    warnings: [],
    ignored: [],
    ...extra,
  };
}

const nav = (n: number): Change => ({ kind: 'navigate', tabId: n, title: `T${n}`, from: `https://a.com/${n}`, to: `https://b.com/${n}` });

describe('confirmation dialog', () => {
  it('lists URL loads with the old and new URL, and warns that they cannot be undone', () => {
    const sections = changeSections(planOf([nav(1)]));
    expect(sections[0]).toEqual(['Warning', ['Loading a new URL cannot be undone here; unsaved input on those pages is lost'], 'warn']);
    expect(sections[1]).toEqual(['Load a new URL', ['~ T1: https://a.com/1 → https://b.com/1']]);
  });

  it('counts the pages when many load at once', () => {
    const sections = changeSections(planOf(Array.from({ length: MANY_PAGES }, (_, i) => nav(i))));
    expect(sections[0]![1][0]).toBe(`${MANY_PAGES} tabs load a new page at once. Unsaved input on those pages is lost`);
  });

  it('lists ignored title edits by line', () => {
    const p = planOf([], { ignored: [{ line: 2, message: 'Title edits are ignored: "Code"' }] });
    expect(changeSections(p)).toEqual([['Ignored (tabs cannot be renamed; titles are restored)', ['Line 3: "Code"'], 'warn']]);
  });

  it('marks closes and opens, and warns when every tab closes', () => {
    const p = planOf(
      [
        { kind: 'close', tabId: 1, title: 'A' },
        { kind: 'open', url: 'https://x.com/' },
      ],
      { entries: [] },
    );
    expect(changeSections(p)).toEqual([
      ['Warning', ['Every tab is closed, so the window closes too'], 'warn'],
      ['Close', ['− A']],
      ['Open', ['+ https://x.com/']],
    ]);
  });
});

describe('message after writing', () => {
  it('summarises what happened and how to reopen closed tabs', () => {
    const p = planOf(
      [{ kind: 'close', tabId: 1, title: 'A' }, nav(2), { kind: 'move', title: 'B' }, { kind: 'rename-group', from: 'a', to: 'b' }],
      { ignored: [{ line: 0, message: '' }] },
    );
    expect(appliedMessage(p, '⌘⇧T')).toBe('Applied: closed 1, loaded 1, moved 1, 1 group change. Ignored 1 title edit. ⌘⇧T reopens closed tabs');
  });

  it('does not mention reopening when nothing closed', () => {
    expect(appliedMessage(planOf([{ kind: 'move', title: 'B' }]), 'X')).toBe('Applied: moved 1');
  });
});

describe('dialog keys', () => {
  it('ignores held keys, so the Enter of :w cannot confirm', () => {
    expect(dialogHandles({ key: 'Enter', repeat: true })).toBe(false);
    expect(dialogHandles({ key: 'Enter' })).toBe(true);
    expect(dialogHandles({ key: 'Shift' })).toBe(false);
  });

  it('confirms with y or Enter and cancels with n, q or Esc', () => {
    expect(['y', 'Enter', 'n', 'q', 'Escape', 'x'].map(confirmAnswer)).toEqual([true, true, false, false, false, undefined]);
  });

  it('closes help only on q, Esc, Enter or g?', () => {
    expect(helpCloses('x', '')).toBe(false);
    expect(helpCloses('?', '')).toBe(false);
    expect(helpCloses('?', 'g')).toBe(true);
    expect(helpCloses('q', '')).toBe(true);
  });

  it('scrolls with j, k, Ctrl-D, Ctrl-U, g and G', () => {
    expect(scrollAmount({ key: 'j' })).toBe(0.1);
    expect(scrollAmount({ key: 'k' })).toBe(-0.1);
    expect(scrollAmount({ key: 'd', ctrlKey: true })).toBe(0.5);
    expect(scrollAmount({ key: 'u', ctrlKey: true })).toBe(-0.5);
    expect(scrollAmount({ key: 'g' })).toBe('top');
    expect(scrollAmount({ key: 'G' })).toBe('bottom');
    expect(scrollAmount({ key: 'd' })).toBeUndefined();
  });
});

describe('title column', () => {
  it('leaves room for URLs in a narrow window', () => {
    // 885px at 8.4px per character: 93 columns, minus 50 for the URL.
    expect(fitTitleWidth(885, 8.4, 80)).toBe(43);
  });

  it('is capped in a wide window and never narrower than 24', () => {
    expect(fitTitleWidth(2400, 8.4, 80)).toBe(80);
    expect(fitTitleWidth(400, 8.4, 80)).toBe(24);
  });

  it('uses the cap before the editor is measured', () => {
    expect(fitTitleWidth(0, 8.4, 80)).toBe(80);
    expect(fitTitleWidth(900, 0, 80)).toBe(80);
  });
});

describe('uncaught errors', () => {
  it('reports an invalid pattern as E486', () => {
    expect(uncaughtMessage('Uncaught SyntaxError: Invalid regular expression: /?a/: Nothing to repeat')).toBe(
      'E486: Invalid regular expression: /?a/: Nothing to repeat',
    );
    expect(uncaughtMessage('Uncaught TypeError: x')).toBe('Error: TypeError: x');
  });
});

describe('rejected promises', () => {
  // #43: a failed write, reload or switch showed nothing.
  it('report the reason\'s message', () => {
    expect(uncaughtMessage(reasonText(new Error('No window with id: 7.')))).toBe('Error: No window with id: 7.');
    expect(reasonText({ message: 'Tabs cannot be edited right now' })).toBe('Tabs cannot be edited right now');
    expect(reasonText('plain')).toBe('plain');
    expect(reasonText(undefined)).toBe('undefined');
  });
});

describe('failed writes', () => {
  // #58: every failure was joined into one message line.
  it('name a single failure in the message and count several', () => {
    expect(failureMessage(['close A: gone'])).toBe('1 action failed: close A: gone');
    expect(failureMessage(['close A: gone', 'move B: gone'])).toBe('2 actions failed');
  });
});

describe('buffer rewrites', () => {
  it('are their own undo step, even right after typing', () => {
    let state = EditorState.create({ doc: 'a', extensions: history() });
    const run = (spec: TransactionSpec) => (state = state.update(spec).state);
    run({ changes: { from: 1, insert: 'b' }, userEvent: 'input.type' });
    run(rewriteSpec(state.doc.toString(), 'rewritten'));
    undo({ state, dispatch: (tr: Transaction) => (state = tr.state) });
    expect(state.doc.toString()).toBe('ab');
  });
});
