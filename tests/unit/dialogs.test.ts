// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { EditorView } from '@codemirror/view';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorApp } from '../../src/editor/state';
import { confirmSections, reportFailures } from '../../src/editor/dialogs';

// The editor page's own markup, so the dialog's buttons are the ones users see.
const page = readFileSync(path.join(import.meta.dirname, '../../entrypoints/manager/index.html'), 'utf8');

let app: EditorApp;
beforeEach(() => {
  document.body.innerHTML = new DOMParser().parseFromString(page, 'text/html').body.innerHTML;
  app = new EditorApp('', document);
  app.view = new EditorView({ parent: app.dom.editor });
});

const press = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const button = (answer: string) => app.dom.confirm.querySelector<HTMLButtonElement>(`[data-answer="${answer}"]`)!;
const label = (el: HTMLElement) => el.textContent!.replace(/\s+/g, ' ').trim();
const items = () => [...app.dom.confirmBody.querySelectorAll('li')].map((li) => li.textContent);

// #58: with several failures only the first could be read in the message line.
describe('reporting failed actions', () => {
  it('shows one failure in the message line only', () => {
    reportFailures(app, ['Close "Example": No tab with id: 5.']);
    expect(app.dom.message.textContent).toBe('1 action failed: Close "Example": No tab with id: 5.');
    expect(app.dom.message.classList.contains('error')).toBe(true);
    expect(app.dom.confirm.hidden).toBe(true);
  });

  it('adds a note after the failures in the message line', () => {
    reportFailures(app, ['Delete "Old": No bookmark'], '. Older :undowrite history was dropped');
    expect(app.dom.message.textContent).toBe('1 action failed: Delete "Old": No bookmark. Older :undowrite history was dropped');
  });

  it('lists several failures in a dialog with only an OK button, then restores Cancel and Apply', async () => {
    reportFailures(app, ['Close "A": No tab with id: 5.', 'Open "B": Illegal URL']);
    expect(app.dom.message.textContent).toBe('2 actions failed');
    expect(app.dom.confirm.hidden).toBe(false);
    expect(app.dom.confirmTitle.textContent).toBe('2 actions failed');
    expect(items()).toEqual(['Close "A": No tab with id: 5.', 'Open "B": Illegal URL']);
    expect(button('no').hidden).toBe(true);
    expect(label(button('yes'))).toBe('Enter OK');

    press('Enter');
    expect(app.dom.confirm.hidden).toBe(true);
    await Promise.resolve();
    expect(button('no').hidden).toBe(false);
    expect(label(button('no'))).toBe('n Cancel');
    expect(label(button('yes'))).toBe('y Apply');

    // The next confirmation works as before: n still cancels.
    const answer = confirmSections(app, 'Apply 1 change?', [['Close', ['A'], 'del']]);
    press('n');
    await expect(answer).resolves.toBe(false);
  });

  it('closes on any answer key or a click on OK, not on other keys', async () => {
    reportFailures(app, ['a', 'b']);
    press('x');
    expect(app.dom.confirm.hidden).toBe(false);
    press('n');
    expect(app.dom.confirm.hidden).toBe(true);
    await Promise.resolve();

    reportFailures(app, ['a', 'b']);
    button('yes').click();
    expect(app.dom.confirm.hidden).toBe(true);
    await Promise.resolve();
    expect(label(button('yes'))).toBe('y Apply');
  });
});

// #43: a rejected call that nothing awaited (a write, reload or switch) failed silently.
describe('uncaught rejections', () => {
  it('shows the reason in the message line', async () => {
    (globalThis as { chrome?: unknown }).chrome = {};
    const { startEditor } = await import('../../src/editor/start');
    startEditor();
    const message = document.getElementById('message')!;
    // Without the browser APIs loading fails; wait so that message does not overwrite ours.
    await vi.waitFor(() => expect(message.textContent).toMatch(/^Could not load the window/));

    const rejected = (reason: unknown) => window.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }));
    rejected(new Error('No window with id: 7.'));
    expect(message.textContent).toBe('Error: No window with id: 7.');
    expect(message.classList.contains('error')).toBe(true);

    rejected('Tabs cannot be edited right now');
    expect(message.textContent).toBe('Error: Tabs cannot be edited right now');
  });
});
