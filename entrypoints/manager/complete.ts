/** Completion for the `:` line: command names and their arguments. */

export interface Item {
  value: string;
  description: string;
}

/** Ex commands, Tabspoon's and the Vim library's, with the abbreviation each accepts. */
export const COMMANDS: [name: string, short: string, description: string][] = [
  ['write', 'w', 'Apply changes to the browser (:w! even if the window changed)'],
  ['wq', 'wq', 'Apply and close'],
  ['xit', 'x', 'Apply and close'],
  ['quit', 'q', 'Close (:q! discards changes)'],
  ['edit', 'e', 'Reload (:e! discards changes); :e bookmarks, :e tabs, :e # switch buffers'],
  ['wall', 'wa', 'Apply changes in both buffers'],
  ['bm', 'bm', 'Edit bookmarks; :bm folder roots the buffer at a folder'],
  ['undowrite', 'undow', 'Put back the bookmarks the last write deleted'],
  ['export', 'exp', 'Save bookmarks as an HTML file browsers can import'],
  ['sort', 'sor', 'Sort tabs by title, url or domain (! reverses)'],
  ['groupby', 'groupb', 'Group ungrouped tabs that share a domain'],
  ['dedup', 'ded', 'Delete duplicate tabs'],
  ['cleanurls', 'cleanu', 'Remove tracking parameters from URLs'],
  ['move', 'm', 'Move lines below an address: :m0, :m$, :m+2'],
  ['copy', 'co', 'Copy lines below an address; duplicates the tabs'],
  ['t', 't', 'Same as :copy'],
  ['set', 'se', 'Set an option: urls, titles, number, relativenumber'],
  ['colorscheme', 'colo', 'Switch theme'],
  ['help', 'h', 'Show help'],
  ['options', 'opt', 'Open settings'],
  ['substitute', 's', 'Search and replace: :%s/old/new/g'],
  ['global', 'g', 'Run a command on matching lines: :g/youtube/d'],
  ['vglobal', 'v', 'Run a command on lines that do not match'],
  ['normal', 'norm', 'Run normal-mode keys on lines'],
  ['delete', 'd', 'Delete lines (closes the tabs on write)'],
  ['yank', 'y', 'Yank lines'],
  ['put', 'pu', 'Put a register below the line'],
  ['join', 'j', 'Join lines'],
  ['undo', 'u', 'Undo'],
  ['redo', 'red', 'Redo'],
  ['marks', 'marks', 'List marks'],
  ['delmarks', 'delm', 'Delete marks'],
  ['registers', 'reg', 'List registers'],
  ['nohlsearch', 'noh', 'Clear the search highlight'],
  ['map', 'map', 'Map keys (this session only)'],
  ['nnoremap', 'nn', 'Map keys in normal mode (this session only)'],
  ['unmap', 'unmap', 'Remove a mapping'],
];

const OPTIONS: Item[] = [
  ['urls', 'Show URLs (gd)'],
  ['nourls', 'Hide URLs'],
  ['titles', 'Show titles (gD)'],
  ['notitles', 'Hide titles: the URL view'],
  ['number', 'Line numbers'],
  ['nonumber', ''],
  ['relativenumber', 'Relative line numbers'],
  ['norelativenumber', ''],
].map(([value, description]) => ({ value: value!, description: description! }));

const SORT_KEYS: Item[] = [
  { value: 'title', description: 'By title (default)' },
  { value: 'url', description: 'By URL' },
  { value: 'domain', description: 'By domain' },
];

/** A line range before the command: `%`, `'<,'>`, `.,$`, `3,7`, `.+1`. */
const RANGE = /^(?:[\s\d.$%,;+-]|'[\w<>])*/;

/** The command a typed name stands for, as the Vim library resolves abbreviations. */
export function commandOf(typed: string): string | undefined {
  for (let i = typed.length; i > 0; i--) {
    const c = COMMANDS.find(([, short]) => short === typed.slice(0, i));
    if (c && c[0].startsWith(typed)) return c[0];
  }
  return COMMANDS.find(([name]) => name === typed)?.[0];
}

/**
 * Matches for the text on the `:` line. `head` is the text kept in front of the match: the
 * range, or the command and the space after it.
 */
export function complete(input: string, themes: string[], folders: string[] = []): { head: string; items: Item[] } {
  const range = RANGE.exec(input)![0];
  const rest = input.slice(range.length);
  const m = /^([a-zA-Z]*)(!?)(\s+)(.*)$/.exec(rest);
  if (!m) {
    if (!/^[a-zA-Z]*$/.test(rest)) return { head: input, items: [] };
    const items = COMMANDS.filter(([name]) => name.startsWith(rest)).map(([value, , description]) => ({ value, description }));
    return { head: range, items };
  }
  const [, name, bang, space, arg] = m;
  const head = range + name + bang + space;
  const last = arg!.split(/\s+/).pop()!;
  const argHead = head + arg!.slice(0, arg!.length - last.length);
  const pick = (list: Item[]) => ({ head: argHead, items: list.filter((i) => i.value.startsWith(last.toLowerCase())) });
  // Folder paths contain spaces, so they match the whole argument, ignoring case.
  const pickPath = (list: string[]) => ({
    head,
    items: list.filter((v) => v.toLowerCase().startsWith(arg!.toLowerCase())).map((value) => ({ value, description: '' })),
  });
  switch (commandOf(name!)) {
    case 'edit':
      return pickPath(['bookmarks', 'tabs', '#', ...folders.map((f) => `bookmarks/${f}`)]);
    case 'bm':
      return pickPath(folders);
    case 'set':
      return pick(OPTIONS);
    case 'colorscheme':
      return pick(themes.map((value) => ({ value, description: '' })));
    case 'sort':
      return pick(SORT_KEYS);
    case 'groupby':
      return pick([{ value: 'domain', description: '' }]);
    default:
      return { head: input, items: [] };
  }
}

/**
 * The next selection when cycling through `n` matches; -1 stands for the text as typed, which
 * Vim returns to after the last match.
 */
export function cycle(index: number, n: number, dir: 1 | -1): number {
  if (n === 0) return -1;
  const next = index + dir;
  if (next >= n) return -1;
  if (next < -1) return n - 1;
  return next;
}
