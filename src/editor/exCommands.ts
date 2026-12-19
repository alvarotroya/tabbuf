import { Vim } from '@replit/codemirror-vim';
import { viewOptions } from '../core/render';
import { cleanUrls, dedupLines, groupByDomain, moveLines, parseAddress, sortLines, type SortKey } from '../core/transforms';
import { loadSettings, saveSettings } from '../settings';
import { SYSTEM_THEME, THEMES, themeById } from '../themes';
import { alternate, switchTo } from './buffers';
import { close, goToTab } from './close';
import { rewrite } from './cursor';
import { showHelp, showMessage } from './dialogs';
import { foldCommands, foldedEnd } from './folding';
import { setNumbers } from './setup';
import type { EditorApp } from './state';
import { updateBar } from './status';
import { reload, setField, toggleField } from './tabs/buffer';
import { bufferView, isModified, lookup } from './tabs/model';
import { plural } from './ui';
import { writeActive, writeAll } from './write';

/** The line range of an Ex command, 0-based; the whole buffer when none was given. */
function range(p: { line?: number; lineEnd?: number }): [number, number | undefined] {
  if (p.line === undefined) return [0, undefined];
  return [p.line, p.lineEnd ?? p.line];
}

/** Ex commands, options, actions and key mappings, registered once with the Vim library. */
export function defineVimCommands(app: EditorApp) {
  const { bookmarks } = app;
  const lookupTab = lookup(app);
  const bang = (p: { input: string; argString?: string }) => p.input.includes('!') || !!p.argString?.includes('!');
  const tabsOnly = (what: string) => {
    if (app.active === 'tabs') return false;
    showMessage(app, `${what} works in the tab buffer. Ctrl-^ goes there`, 'error');
    return true;
  };
  const bookmarksOnly = (what: string) => {
    if (app.active === 'bookmarks') return false;
    showMessage(app, `${what} works in the bookmark buffer: :e bookmarks`, 'error');
    return true;
  };
  Vim.defineEx('write', 'w', (_cm, p) => void writeActive(app, bang(p)));
  Vim.defineEx('wq', 'wq', (_cm, p) => void writeActive(app, bang(p)).then((ok) => ok && close(app)));
  Vim.defineEx('xit', 'x', (_cm, p) => void writeActive(app, bang(p)).then((ok) => ok && close(app)));
  Vim.defineEx('wall', 'wa', (_cm, p) => void writeAll(app, bang(p)));
  Vim.defineEx('quit', 'q', (_cm, p) => close(app, bang(p)));
  Vim.defineEx('edit', 'e', (_cm, p) => {
    const arg = (p.argString ?? '').replace('!', '').trim();
    if (arg === '#') return alternate(app);
    if (/^tabs?$/i.test(arg)) return void switchTo(app, 'tabs');
    const m = /^(?:bookmarks?|bm)(?:\/(.*))?$/i.exec(arg);
    if (m) return void switchTo(app, 'bookmarks', m[1] ?? (app.active === 'bookmarks' ? '' : undefined), bang(p));
    if (arg) return showMessage(app, `E32: :e takes tabs, bookmarks, bookmarks/folder or #, not "${arg}"`, 'error');
    if (app.active === 'bookmarks') {
      if (bookmarks.isModified() && !bang(p)) return showMessage(app, 'E37: No write since last change (add ! to override)', 'error');
      return void bookmarks.reload(true).then(() => showMessage(app, 'Reloaded'));
    }
    if (isModified(app) && !bang(p)) {
      showMessage(app, 'E37: No write since last change (add ! to override)', 'error');
    } else void reload(app, { fresh: true }).then(() => showMessage(app, 'Reloaded'));
  });
  Vim.defineEx('bm', 'bm', (_cm, p) => void switchTo(app, 'bookmarks', (p.argString ?? '').trim() || undefined));
  Vim.defineEx('undowrite', 'undow', () => !bookmarksOnly(':undowrite') && void bookmarks.undoWrite());
  Vim.defineEx('export', 'exp', () => !bookmarksOnly(':export') && bookmarks.exportFile());
  Vim.defineEx('sort', 'sor', (_cm, p) => {
    const args = (p.argString ?? '').replace('!', ' ').trim().toLowerCase();
    const key: SortKey | undefined = args === '' ? 'title' : (['title', 'url', 'domain'] as const).find((k) => k === args);
    if (!key) return showMessage(app, 'Usage: :sort[!] [title|url|domain]', 'error');
    const [from, to] = range(p);
    if (app.active === 'bookmarks') return bookmarks.sort(from, to, key, bang(p));
    rewrite(app, (lines) => {
      const out = sortLines(lines, from, to ?? lines.length - 1, { key, reverse: bang(p) }, lookupTab);
      const how = `by ${key}${bang(p) ? ', reversed' : ''}`;
      return { lines: out, message: out.some((l, i) => l !== lines[i]) ? `Sorted ${how}. :w to apply` : `Already sorted ${how}` };
    });
  });
  Vim.defineEx('groupby', 'groupb', (_cm, p) => {
    if (tabsOnly(':groupby')) return;
    const what = (p.argString ?? '').trim().toLowerCase() || 'domain';
    if (what !== 'domain') return showMessage(app, 'Usage: :groupby domain', 'error');
    rewrite(app, (lines) => {
      const r = groupByDomain(lines, lookupTab);
      return {
        lines: r.lines,
        message: r.groups ? `${r.groups} domain group${r.groups === 1 ? '' : 's'}. :w to apply` : 'No domain has more than one ungrouped tab',
      };
    });
  });
  Vim.defineEx('dedup', 'ded', (_cm, p) => {
    const [from, to] = range(p);
    if (app.active === 'bookmarks') return bookmarks.dedup(from, to);
    rewrite(app, (lines) => {
      const r = dedupLines(lines, from, to ?? lines.length - 1, lookupTab);
      return {
        lines: r.lines,
        message: r.removed ? `Removed ${r.removed} duplicate${r.removed === 1 ? '' : 's'}. :w to close them` : 'No duplicates',
      };
    });
  });
  Vim.defineEx('cleanurls', 'cleanu', (_cm, p) => {
    const [from, to] = range(p);
    if (app.active === 'bookmarks') return bookmarks.cleanUrls(from, to);
    const v = bufferView(app);
    rewrite(app, (lines) => {
      const r = cleanUrls(lines, from, to ?? lines.length - 1, lookupTab, v);
      return {
        lines: r.lines,
        message: r.changed ? `Removed tracking parameters from ${plural(r.changed, 'URL')}. :w to load them` : 'No tracking parameters',
      };
    });
  });
  const moveOrCopy = (copy: boolean) => (cm: { getCursor(): { line: number } }, p: { line?: number; lineEnd?: number; argString?: string }) => {
    const count = app.view.state.doc.lines;
    const from = p.line ?? cm.getCursor().line;
    // A closed fold moves as a whole, as in Vim.
    const to = foldedEnd(app.view.state, p.lineEnd ?? from);
    const address = parseAddress(p.argString ?? '', cm.getCursor().line, count);
    if (address === undefined) return showMessage(app, `E14: Invalid address. Usage: :${copy ? 't' : 'm'} 0 | N | . | $ | +N | -N`, 'error');
    rewrite(app, (lines) => {
      const out = moveLines(lines, from, to, address, copy);
      if (typeof out === 'string') {
        showMessage(app, out, 'error');
        return { lines, message: '' };
      }
      const n = to - from + 1;
      const what = app.active === 'tabs' ? 'duplicate the tabs' : 'create the copies';
      return { lines: out, message: copy ? `${plural(n, 'line')} copied. :w to ${what}` : `${plural(n, 'line')} moved` };
    });
  };
  Vim.defineEx('move', 'm', moveOrCopy(false));
  Vim.defineEx('copy', 'co', moveOrCopy(true));
  Vim.defineEx('t', 't', moveOrCopy(true));
  Vim.defineEx('help', 'h', () => void showHelp(app));
  for (const field of ['urls', 'titles'] as const) {
    Vim.defineOption(field, undefined, 'boolean', [], (value?: boolean, cm?: unknown) => {
      if (value === undefined) return viewOptions(app.active === 'bookmarks' ? bookmarks.bufferView() : bufferView(app))[field] !== false;
      if (cm && app.active === 'bookmarks') bookmarks.setField(field, value);
      else if (cm) setField(app, field, value);
      return undefined;
    });
  }
  Vim.defineOption('number', undefined, 'boolean', ['nu'], (value?: boolean, cm?: unknown) => {
    if (value === undefined) return app.numbers === 'absolute';
    if (cm) setNumbers(app, value ? 'absolute' : app.numbers === 'absolute' ? 'off' : app.numbers);
    return undefined;
  });
  Vim.defineOption('relativenumber', undefined, 'boolean', ['rnu'], (value?: boolean, cm?: unknown) => {
    if (value === undefined) return app.numbers === 'relative';
    if (cm) setNumbers(app, value ? 'relative' : app.numbers === 'relative' ? 'off' : app.numbers);
    return undefined;
  });
  Vim.defineEx('options', 'opt', () => void chrome.runtime.openOptionsPage());
  Vim.defineEx('colorscheme', 'colo', (_cm, p) => {
    const name = (p.argString ?? '').trim().toLowerCase();
    const names = [SYSTEM_THEME.id, ...THEMES.map((t) => t.id)];
    if (!name) {
      void loadSettings().then((s) => showMessage(app, `${s.theme}. Available: ${names.join(', ')}`));
      return;
    }
    if (name !== SYSTEM_THEME.id && !themeById(name)) {
      showMessage(app, `E185: Cannot find color scheme '${name}'. Available: ${names.join(', ')}`, 'error');
      return;
    }
    void saveSettings({ theme: name });
  });
  const toggle = (field: 'urls' | 'titles') => {
    if (app.active === 'tabs') return toggleField(app, field);
    bookmarks.setField(field, !viewOptions(bookmarks.bufferView())[field]);
    updateBar(app);
  };
  Vim.defineAction('tbGoToTab', () => (app.active === 'tabs' ? void goToTab(app) : bookmarks.enter(() => foldCommands.za(app.view))));
  Vim.defineAction('tbClose', () => close(app));
  Vim.defineAction('tbHelp', () => void showHelp(app));
  Vim.defineAction('tbToggleUrls', () => toggle('urls'));
  Vim.defineAction('tbToggleTitles', () => toggle('titles'));
  Vim.defineAction('tbAlternate', () => alternate(app));
  Vim.defineAction('tbReload', () => {
    const modified = app.active === 'tabs' ? isModified(app) : bookmarks.isModified();
    if (modified) showMessage(app, 'Unsaved changes. Use :e! to discard them and reload', 'error');
    else void (app.active === 'tabs' ? reload(app) : bookmarks.reload()).then(() => showMessage(app, 'Reloaded'));
  });
  for (const [keys, run] of Object.entries(foldCommands)) {
    Vim.defineAction(`tbFold${keys}`, () => void run(app.view));
    Vim.mapCommand(keys, 'action', `tbFold${keys}`, {}, { context: 'normal' });
  }
  Vim.mapCommand('<C-^>', 'action', 'tbAlternate', {}, { context: 'normal' });
  Vim.mapCommand('<C-6>', 'action', 'tbAlternate', {}, { context: 'normal' });
  Vim.mapCommand('<CR>', 'action', 'tbGoToTab', {}, { context: 'normal' });
  Vim.mapCommand('q', 'action', 'tbClose', {}, { context: 'normal' });
  Vim.mapCommand('g?', 'action', 'tbHelp', {}, { context: 'normal' });
  Vim.mapCommand('gd', 'action', 'tbToggleUrls', {}, { context: 'normal' });
  Vim.mapCommand('gD', 'action', 'tbToggleTitles', {}, { context: 'normal' });
  Vim.mapCommand('<C-l>', 'action', 'tbReload', {}, { context: 'normal' });
}
