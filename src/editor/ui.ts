/**
 * Editor behaviour that does not need the page: dialog contents and keys, messages, sizes
 * and buffer rewrites. Kept apart from main.ts so it can be unit tested.
 */

import { isolateHistory } from '@codemirror/commands';
import type { TransactionSpec } from '@codemirror/state';
import type { Change, Plan } from '../core/plan';

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** From this many tabs loading new pages at once, the dialog gives the count. */
export const MANY_PAGES = 10;

export type Section = [title: string, items: string[], cls?: string];

/** The confirmation dialog's sections, empty ones left out, warnings first. */
export function changeSections(p: Plan): Section[] {
  const by = <K extends Change['kind']>(kind: K) => p.changes.filter((c): c is Extract<Change, { kind: K }> => c.kind === kind);
  const navigate = by('navigate');
  const sections: Section[] = [
    ['Close', by('close').map((c) => `− ${c.title}`)],
    ['Open', by('open').map((c) => `+ ${c.url}`)],
    ['Load a new URL', navigate.map((c) => `~ ${c.title}: ${c.from} → ${c.to}`)],
    ['Duplicate', by('duplicate').map((c) => c.title)],
    ['Move', by('move').map((c) => c.title)],
    ['Change group', by('regroup').map((c) => `${c.title}: ${c.from ?? 'no group'} → ${c.to ?? 'no group'}`)],
    [
      'Groups',
      [
        ...by('create-group').map((c) => `New: ${c.name}${c.color ? ` (${c.color})` : ''}, ${plural(c.size, 'tab')}`),
        ...by('rename-group').map((c) => `Rename: ${c.from} → ${c.to}`),
        ...by('recolor-group').map((c) => `Colour: ${c.name}, ${c.from} → ${c.to}`),
        ...by('collapse-group').map((c) => `${c.collapsed ? 'Collapse' : 'Expand'}: ${c.name}`),
        ...by('remove-group').map((c) => `Remove: ${c.name}`),
      ],
    ],
    ['Skipped', p.warnings.map((w) => w.message), 'warn'],
    [
      'Ignored (tabs cannot be renamed; titles are restored)',
      p.ignored.map((w) => `Line ${w.line + 1}: ${w.message.replace(/^Title edits are ignored: /, '')}`),
      'warn',
    ],
  ];
  const warnings: string[] = [];
  if (p.entries.length === 0) warnings.push('Every tab is closed, so the window closes too');
  if (navigate.length >= MANY_PAGES) warnings.push(`${navigate.length} tabs load a new page at once. Unsaved input on those pages is lost`);
  else if (navigate.length > 0) warnings.push('Loading a new URL cannot be undone here; unsaved input on those pages is lost');
  if (warnings.length > 0) sections.unshift(['Warning', warnings, 'warn']);
  return sections.filter(([, items]) => items.length > 0);
}

/** What the message line says after a successful write. */
export function appliedMessage(p: Plan, reopenKey: string): string {
  const count = (kind: Change['kind']) => p.changes.filter((c) => c.kind === kind).length;
  const parts: string[] = [];
  const closed = count('close');
  if (closed) parts.push(`closed ${closed}`);
  const opened = count('open') + count('duplicate');
  if (opened) parts.push(`opened ${opened}`);
  if (count('navigate')) parts.push(`loaded ${count('navigate')}`);
  if (count('move')) parts.push(`moved ${count('move')}`);
  const grouped = p.changes.length - closed - opened - count('navigate') - count('move');
  if (grouped) parts.push(plural(grouped, 'group change'));
  let text = `Applied: ${parts.join(', ')}`;
  if (p.ignored.length) text += `. Ignored ${plural(p.ignored.length, 'title edit')}`;
  if (closed) text += `. ${reopenKey} reopens closed tabs`;
  return text;
}

/** The message line after a write in which some actions failed; one failure is named. */
export function failureMessage(failures: string[]): string {
  const head = `${plural(failures.length, 'action')} failed`;
  return failures.length === 1 ? `${head}: ${failures[0]}` : head;
}

export interface KeyLike {
  key: string;
  ctrlKey?: boolean;
  repeat?: boolean;
}

const MODIFIERS = ['Shift', 'Control', 'Alt', 'Meta'];

/**
 * Whether a dialog should react to a key at all. Held keys are ignored, so the Enter that
 * ran `:w` cannot also confirm the dialog.
 */
export function dialogHandles(e: KeyLike): boolean {
  return !e.repeat && !MODIFIERS.includes(e.key);
}

/** The confirmation dialog's answer to a key, or undefined to keep it open. */
export function confirmAnswer(key: string): boolean | undefined {
  if (key === 'y' || key === 'Enter') return true;
  if (key === 'n' || key === 'Escape' || key === 'q') return false;
  return undefined;
}

/** Whether a key closes help; `previous` is the key before it, for `g?`. */
export function helpCloses(key: string, previous: string): boolean {
  return key === 'q' || key === 'Escape' || key === 'Enter' || (previous === 'g' && key === '?');
}

/** Keys that scroll a dialog, as a fraction of its height, or to its top or bottom. */
export function scrollAmount(e: KeyLike): number | 'top' | 'bottom' | undefined {
  if (e.key === 'j' || e.key === 'ArrowDown') return 0.1;
  if (e.key === 'k' || e.key === 'ArrowUp') return -0.1;
  if ((e.ctrlKey && e.key === 'd') || e.key === 'PageDown' || e.key === ' ') return 0.5;
  if ((e.ctrlKey && e.key === 'u') || e.key === 'PageUp') return -0.5;
  if (e.key === 'g' && !e.ctrlKey) return 'top';
  if (e.key === 'G') return 'bottom';
  return undefined;
}

/** Room kept for the URL and badges when sizing the title column, in characters. */
export const URL_ROOM = 50;

/** Horizontal space the editor uses besides text: padding, icons and the line edge. */
const CHROME_PX = 96;

/**
 * Widest title column, in characters: what leaves room for URLs in an editor `width`
 * pixels wide, between 24 and `cap`. Titles longer than the column push their URL right.
 */
export function fitTitleWidth(width: number, charWidth: number, cap: number): number {
  if (!(width > 0) || !(charWidth > 0)) return cap;
  const columns = Math.floor((width - CHROME_PX) / charWidth);
  return Math.max(24, Math.min(cap, columns - URL_ROOM));
}

/** The message for an error the page did not catch, such as an invalid pattern in :s. */
export function uncaughtMessage(message: string): string {
  const text = message.replace(/^Uncaught (SyntaxError: )?/, '');
  return /regular expression/i.test(text) ? `E486: ${text}` : `Error: ${text}`;
}

/** The text of a rejected promise's reason, for uncaughtMessage. */
export function reasonText(reason: unknown): string {
  if (reason instanceof Error) return reason.message;
  if (typeof reason === 'object' && reason !== null && typeof (reason as { message?: unknown }).message === 'string') {
    return (reason as { message: string }).message;
  }
  return String(reason);
}

/** Replace the whole buffer as its own undo step, never merged with typing just before. */
export function rewriteSpec(before: string, text: string): TransactionSpec {
  return { changes: { from: 0, to: before.length, insert: text }, annotations: isolateHistory.of('full') };
}
