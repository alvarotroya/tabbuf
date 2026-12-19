// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import html from '../../entrypoints/manager/index.html?raw';
import { confirmSections, reportFailures, showHelp } from '../../src/editor/dialogs';
import { EditorApp } from '../../src/editor/state';

const app = () => Object.assign(new EditorApp('', document), { view: { focus: vi.fn() } });
function press(target: HTMLElement, key: string, options: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options });
  return target.dispatchEvent(event);
}

beforeEach(() => {
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
});
afterEach(() => {
  const dialog = document.querySelector<HTMLElement>('.overlay:not([hidden]) .dialog');
  if (dialog) press(dialog, 'Escape');
});

describe('dialog keyboard access', () => {
  it('wraps Tab and Shift+Tab inside the modal', async () => {
    const result = confirmSections(app(), 'Apply?', []);
    const dialog = document.querySelector<HTMLElement>('#confirm .dialog')!;
    const [cancel, apply] = dialog.querySelectorAll('button');
    press(dialog, 'Tab');
    expect(document.activeElement).toBe(cancel);
    press(cancel!, 'Tab');
    expect(document.activeElement).toBe(apply);
    press(apply!, 'Tab');
    expect(document.activeElement).toBe(cancel);
    press(cancel!, 'Tab', { shiftKey: true });
    expect(document.activeElement).toBe(apply);
    press(apply!, 'Escape');
    await expect(result).resolves.toBe(false);
  });

  it('skips the hidden Cancel button in the failed-actions dialog', async () => {
    const editor = app();
    reportFailures(editor, ['Close A failed', 'Close B failed']);
    const dialog = editor.dom.confirm.querySelector<HTMLElement>('.dialog')!;
    const ok = dialog.querySelector<HTMLButtonElement>('[data-answer="yes"]')!;
    press(dialog, 'Tab');
    expect(document.activeElement).toBe(ok);
    press(ok, 'Tab', { shiftKey: true });
    expect(document.activeElement).toBe(ok);
    ok.click();
    await Promise.resolve();
    expect(editor.dom.confirm.hidden).toBe(true);
  });

  it('leaves copy and focused button activation to the browser, but blocks held Enter', async () => {
    const result = confirmSections(app(), 'Apply?', [['Close', ['https://example.test'], '']]);
    const dialog = document.querySelector<HTMLElement>('#confirm .dialog')!;
    const cancel = dialog.querySelector<HTMLButtonElement>('[data-answer="no"]')!;
    expect(press(dialog, 'c', { ctrlKey: true })).toBe(true);
    expect(press(dialog, 'c', { metaKey: true })).toBe(true);
    cancel.focus();
    expect(press(cancel, 'Enter', { repeat: true })).toBe(false);
    expect(press(cancel, 'Enter')).toBe(true);
    expect(press(cancel, ' ')).toBe(true);
    cancel.click();
    await expect(result).resolves.toBe(false);
  });

  it('keeps Ctrl+D/Ctrl+U scrolling and provides a Help close button', () => {
    const editor = app();
    showHelp(editor);
    const dialog = editor.dom.help.querySelector<HTMLElement>('.dialog')!;
    Object.defineProperty(dialog, 'clientHeight', { value: 100 });
    dialog.scrollBy = vi.fn();
    press(dialog, 'd', { ctrlKey: true });
    press(dialog, 'u', { ctrlKey: true });
    expect(dialog.scrollBy).toHaveBeenNthCalledWith(1, { top: 50 });
    expect(dialog.scrollBy).toHaveBeenNthCalledWith(2, { top: -50 });
    dialog.querySelector<HTMLButtonElement>('[data-answer="close"]')!.click();
    expect(editor.dom.help.hidden).toBe(true);
  });
});
