import type { Plan } from '../core/plan';
import type { EditorApp } from './state';
import { changeSections, confirmAnswer, dialogHandles, failureMessage, helpCloses, plural, scrollAmount, type Section } from './ui';

/** The message line under the buffer. */
export function showMessage(app: EditorApp, text: string, kind: 'info' | 'error' = 'info') {
  app.dom.message.textContent = text;
  app.dom.message.classList.toggle('error', kind === 'error');
}

export function confirmPlan(app: EditorApp, p: Plan): Promise<boolean> {
  return confirmSections(app, `Apply ${plural(p.changes.length, 'change')}?`, changeSections(p));
}

export function confirmSections(app: EditorApp, title: string, sections: Section[]): Promise<boolean> {
  fillSections(app, title, sections);
  return modal(app, app.dom.confirm, confirmAnswer, (answer) => answer === 'yes');
}

/**
 * Say that some actions of a write failed, followed by `note`: one in the message line, more as
 * a list in the confirmation dialog, which then has only an OK button.
 */
export function reportFailures(app: EditorApp, failures: string[], note = '') {
  showMessage(app, failureMessage(failures) + note, 'error');
  if (failures.length < 2) return;
  fillSections(app, failureMessage(failures), [['Failed', failures, 'warn']]);
  const no = app.dom.confirm.querySelector<HTMLElement>('[data-answer="no"]');
  const yes = app.dom.confirm.querySelector<HTMLElement>('[data-answer="yes"]');
  const label = yes ? [...yes.childNodes] : [];
  if (no) no.hidden = true;
  const kbd = document.createElement('kbd');
  kbd.textContent = 'Enter';
  yes?.replaceChildren(kbd, ' OK');
  void modal(app, app.dom.confirm, (key) => (confirmAnswer(key) === undefined ? undefined : true), () => true).then(() => {
    if (no) no.hidden = false;
    yes?.replaceChildren(...label);
  });
}

function fillSections(app: EditorApp, title: string, sections: Section[]) {
  const body = app.dom.confirmBody;
  body.replaceChildren();
  app.dom.confirmTitle.textContent = title;
  for (const [title, items, cls] of sections) {
    const h = document.createElement('h3');
    h.textContent = `${title} (${items.length})`;
    const ul = document.createElement('ul');
    if (cls) ul.className = cls;
    for (const item of items) {
      const li = document.createElement('li');
      li.textContent = item;
      li.title = item;
      ul.append(li);
    }
    body.append(h, ul);
  }
}

/**
 * Show a dialog until `onKey` or a button with `data-answer` gives a result. Held keys are
 * ignored, so the Enter that confirmed `:w` cannot also confirm the dialog.
 */
function modal<T>(
  app: EditorApp,
  el: HTMLElement,
  onKey: (key: string, e: KeyboardEvent) => T | undefined,
  onButton?: (answer: string) => T,
): Promise<T> {
  el.hidden = false;
  const dialog = el.querySelector<HTMLElement>('.dialog')!;
  dialog.scrollTop = 0;
  dialog.focus();
  return new Promise((resolve) => {
    const finish = (result: T) => {
      window.removeEventListener('keydown', handler, true);
      el.removeEventListener('click', clicked);
      el.hidden = true;
      app.view.focus();
      resolve(result);
    };
    const handler = (e: KeyboardEvent) => {
      e.stopPropagation();
      const scrollChord = e.ctrlKey && !e.altKey && !e.shiftKey && (e.key === 'd' || e.key === 'u');
      if (e.metaKey || (e.ctrlKey && !scrollChord)) return;

      const focused = document.activeElement;
      if (e.key === 'Tab') {
        e.preventDefault();
        const buttons = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button[data-answer]:not(:disabled):not([hidden])'));
        if (!buttons.length) return;
        const index = focused instanceof HTMLButtonElement ? buttons.indexOf(focused) : -1;
        const next = e.shiftKey ? (index <= 0 ? buttons.length - 1 : index - 1) : (index + 1) % buttons.length;
        buttons[next]?.focus();
        return;
      }

      // Let native Enter/Space click the focused button rather than apply the default answer.
      if (
        !e.repeat &&
        (e.key === 'Enter' || e.key === ' ') &&
        focused instanceof HTMLButtonElement &&
        dialog.contains(focused) &&
        focused.hasAttribute('data-answer')
      ) return;

      e.preventDefault();
      if (!dialogHandles(e)) return;
      const result = onKey(e.key, e);
      if (result !== undefined) return finish(result);
      const amount = scrollAmount(e);
      if (amount === 'top') dialog.scrollTop = 0;
      else if (amount === 'bottom') dialog.scrollTop = dialog.scrollHeight;
      else if (amount !== undefined) dialog.scrollBy({ top: amount * dialog.clientHeight });
    };
    const clicked = (e: MouseEvent) => {
      const answer = (e.target as HTMLElement).closest<HTMLElement>('[data-answer]')?.dataset.answer;
      if (answer !== undefined && onButton) finish(onButton(answer));
      else if (e.target === el && onButton) finish(onButton('no'));
    };
    window.addEventListener('keydown', handler, true);
    el.addEventListener('click', clicked);
  });
}

/** Show help; resolves when it is closed. */
export async function showHelp(app: EditorApp): Promise<void> {
  let previous = '';
  await modal(
    app,
    app.dom.help,
    (key) => {
      const closes = helpCloses(key, previous);
      previous = key;
      return closes || undefined;
    },
    () => true,
  );
}
