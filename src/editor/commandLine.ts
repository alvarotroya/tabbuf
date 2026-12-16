import { folderPaths } from '../core/bookmarks/tree';
import { SYSTEM_THEME, THEMES } from '../themes';
import { complete, cycle, type Item } from './complete';
import type { EditorApp } from './state';

/**
 * Tab, Shift-Tab, Ctrl-N and Ctrl-P complete commands and arguments on the `:` line, with the
 * matches in a list above it. Esc closes the list and restores what was typed.
 */
export function setupCompletion(app: EditorApp) {
  const { bookmarks } = app;
  const list = document.createElement('div');
  list.className = 'tb-complete';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Completions');
  list.hidden = true;
  document.body.append(list);
  const themes = [SYSTEM_THEME.id, ...THEMES.map((t) => t.id)];
  let state: { input: HTMLInputElement; typed: string; head: string; items: Item[]; index: number } | undefined;

  const hide = () => {
    state = undefined;
    list.hidden = true;
  };
  const draw = () => {
    if (!state) return hide();
    list.replaceChildren(
      ...state.items.map((item, i) => {
        const row = document.createElement('div');
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(i === state!.index));
        const name = document.createElement('span');
        name.className = 'tb-complete-name';
        name.textContent = item.value;
        const desc = document.createElement('span');
        desc.className = 'tb-complete-desc';
        desc.textContent = item.description;
        row.append(name, desc);
        return row;
      }),
    );
    const panel = state.input.closest('.cm-panels') ?? state.input;
    const rect = state.input.getBoundingClientRect();
    list.style.left = `${Math.max(rect.left - 12, 4)}px`;
    list.style.bottom = `${window.innerHeight - panel.getBoundingClientRect().top + 4}px`;
    list.hidden = false;
    list.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  };

  window.addEventListener(
    'keydown',
    (e) => {
      const input = e.target as HTMLInputElement;
      if (input.tagName !== 'INPUT' || !input.closest('.cm-vim-panel')) return;
      // The prompt is a span holding the prefix as text, then the input: `:` for commands, `/` for search.
      if (input.parentElement?.textContent?.trim() !== ':') return;
      const ctrl = e.ctrlKey && !e.metaKey && !e.altKey;
      const step = e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey ? (e.shiftKey ? -1 : 1) : ctrl && e.key === 'n' ? 1 : ctrl && e.key === 'p' ? -1 : 0;
      if (step !== 0) {
        e.preventDefault();
        e.stopPropagation();
        if (!state || state.input !== input) {
          const r = complete(input.value, themes, bookmarks.tree ? folderPaths(bookmarks.tree) : []);
          // Keep the folder list current for the next Tab while the bookmark buffer is not open.
          if (!bookmarks.loaded) void bookmarks.peek();
          if (r.items.length === 0) return hide();
          if (r.items.length === 1) {
            input.value = r.head + r.items[0]!.value;
            return hide();
          }
          state = { input, typed: input.value, ...r, index: -1 };
          input.addEventListener('blur', hide, { once: true });
        }
        state.index = cycle(state.index, state.items.length, step);
        input.value = state.index === -1 ? state.typed : state.head + state.items[state.index]!.value;
        draw();
        return;
      }
      if (e.key === 'Escape' && state) {
        e.preventDefault();
        e.stopPropagation();
        input.value = state.typed;
        return hide();
      }
      if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) hide();
    },
    true,
  );
}
