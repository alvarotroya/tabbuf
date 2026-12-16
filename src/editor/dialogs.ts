import type { Plan } from '../core/plan';
import type { EditorApp } from './state';
import { changeSections, confirmAnswer, dialogHandles, helpCloses, plural, scrollAmount, type Section } from './ui';

/** The message line under the buffer. */
export function showMessage(app: EditorApp, text: string, kind: 'info' | 'error' = 'info') {
  app.dom.message.textContent = text;
  app.dom.message.classList.toggle('error', kind === 'error');
}

export function confirmPlan(app: EditorApp, p: Plan): Promise<boolean> {
  return confirmSections(app, `Apply ${plural(p.changes.length, 'change')}?`, changeSections(p));
}

export function confirmSections(app: EditorApp, title: string, sections: Section[]): Promise<boolean> {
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
  return modal(app, app.dom.confirm, confirmAnswer, (answer) => answer === 'yes');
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
      e.preventDefault();
      e.stopPropagation();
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

export function showHelp(app: EditorApp) {
  let previous = '';
  void modal(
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
