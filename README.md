# Tabspoon

[![CI](https://github.com/alvarotroya/tabspoon/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/alvarotroya/tabspoon/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/alvarotroya/tabspoon)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/alvarotroya/tabspoon)](https://github.com/alvarotroya/tabspoon/releases/latest)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/alvarotroya/tabspoon/badge)](https://scorecard.dev/viewer/?uri=github.com/alvarotroya/tabspoon)
<!-- Store badge, once published. Keep at most four badges: drop the release badge when adding it.
[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/<extension-id>)](https://chromewebstore.google.com/detail/<extension-id>)
-->

Edit your browser tabs as a text buffer with Vim keys, then write the buffer to apply the changes, as [oil.nvim](https://github.com/stevearc/oil.nvim) does for directories.

![Tabspoon moving a tab into a group, renaming the group and applying the change with :w](docs/media/demo.gif)

**Install:** [load unpacked from source](#install-from-source) (not in a store yet)
<!-- Once published:
**Install:** [Chrome Web Store](https://chromewebstore.google.com/detail/<extension-id>) · [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/<addon-slug>/) · [load unpacked from source](#install-from-source)
-->

Delete a line to close a tab, move lines to reorder, indent under a `## header` to group, edit a header to rename or recolour a group, add a URL line to open a tab. Nothing happens until `:w`, which lists the changes and asks for confirmation.

## Install from source

Tabspoon is not yet in the Chrome Web Store. To build and load it yourself you need Node.js and pnpm (see [Development](#development)):

```bash
pnpm install
pnpm build
```

Then open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select `.output/chrome-mv3`.

## Open it

- Shortcut `Alt+Shift+O` (Option+Shift+O on macOS). Change it in `chrome://extensions/shortcuts`.
- The toolbar icon.
- The page `chrome-extension://<extension id>/manager.html`, which you can bookmark.

By default the editor opens as a tab at the end of the current window, with the cursor on the tab you came from. Pressing the shortcut again (or `q`) closes it and takes you back; `Enter` closes it and switches to the tab under the cursor. There is one editor tab per window. In the settings you can switch to a floating popup window instead.

## Settings and themes

Open the settings with `:options` or from `chrome://extensions`. They have:

- tab or popup mode;
- themes: system light/dark, Light, Dark, Tokyo Night, Tokyo Night Day, Catppuccin Mocha, Catppuccin Latte, Kanagawa Wave, Rosé Pine, Rosé Pine Dawn, Gruvbox Dark, Gruvbox Light, One Dark, Everforest Dark, Nightfox, Dracula, Nord, Solarized Dark, Solarized Light;
- custom CSS, applied after the theme. Every colour and size is a CSS variable you can override, for example:

```css
:root {
  --tb-line-height: 2.2;
  --tb-max-width: 1200px;
  --tb-font: 'Iosevka', monospace;
}
```

The variables are listed on the settings page and in [src/styles/themes.css](src/styles/themes.css).

## Keys

All Vim editing works: counts, text objects, registers, visual mode, `.`, undo. Extra keys:

| Key | Action |
|---|---|
| `Enter` | Go to the tab under the cursor |
| `:w` | Review and apply the changes |
| `:w!` | Apply even though the window was rearranged since the buffer was loaded |
| `:wq`, `:x` | Apply, then close |
| `q`, `:q` | Close (refused with unsaved changes) |
| `:q!` | Discard changes and close |
| `Ctrl-L` | Reload from the browser |
| `:e!` | Discard changes and reload |
| `g?`, `:h` | Help |
| `gd`, `:set urls`, `:set nourls` | Show or hide URLs. Hiding keeps URLs you edited |
| `gD`, `:set titles`, `:set notitles` | Show only URLs (titles drawn in grey for reference), so `:s`, search and `:sort` see only URLs |
| `:m {address}`, `:t {address}` | Move or copy lines below an address (`0`, `N`, `.`, `$`, `+N`, `-N`); copying a tab line duplicates the tab |
| `:g/pattern/d`, `:v/pattern/d` | Close the tabs whose line matches, or all others |
| `Tab`, `Shift-Tab`, `Ctrl-N`, `Ctrl-P` on the `:` line | Complete commands and arguments; `Esc` closes the list. On Windows and Linux Chrome keeps `Ctrl-N` for a new window |
| `:set nu`, `:set rnu` | Line numbers, relative line numbers |
| `:sort`, `:sort!` | Sort tabs by title, or in reverse; `:sort url` and `:sort domain` sort by those. With a range (`:'<,'>sort` from visual mode) only those lines |
| `:groupby domain` | Put ungrouped tabs that share a domain into one group per domain |
| `:dedup` | Delete duplicate tab lines, keeping the pinned tab, else the active one, else the first. Works on a range too |
| `:cleanurls` | Remove tracking parameters (`utm_*`, `fbclid`, `gclid`, …) from URLs. Works on a range too |
| `:options` | Open the settings |

### Bookmarks

`:e bookmarks` (or `:bm`) opens your bookmarks in a second buffer; Tabspoon asks for the bookmarks permission the first time. `:e tabs`, `:e #` or `Ctrl-^` go back. Each buffer keeps its unsaved edits, and `:wa` writes both.

```
Bookmarks bar/
    Work/
        Jira board      https://jira.example.com/
    Weather             https://weather.example.com/
```

- A folder is a line ending in `/`; what is indented under it is inside it. `>>` and `<<` move lines in and out of folders. `o` on a folder opens a line inside it, or after it when the folder is closed.
- Unlike tabs, bookmarks and folders can be renamed by editing their text. `gd` and `gD` switch views as in the tab buffer.
- Folders below the top level start folded: `za`, `zo`, `zc`, `zR`, `zM`. `dd`, `yy` and `>>` on a closed folder take it with its contents.
- Deleting an open folder's line while its contents stay is refused, so they cannot fall into the folder above by accident. Unindent them first (`<`) to keep them.
- The top folders (Bookmarks bar, Other bookmarks) and bookmarks set by an administrator cannot be changed.
- Deleted bookmarks are saved first; `:undowrite` puts the last write's deletions back as new lines, which `:w` recreates (with new IDs and today's date). The last 20 writes are kept.
- `:e bookmarks/Work` edits one folder. `:sort` sorts within folders, folders first; `:dedup` keeps the first copy of each URL across all folders in the range; `:cleanurls` works as on tabs. `:export` saves a bookmarks HTML file; other browsers import its bookmarks bar as their bar.
- `yy` on a tab line and `]p` in the bookmark buffer bookmarks the tab; `]p` of a bookmark line in the tab buffer opens it, and of a folder, opens a tab group. `]p` puts lines at the cursor line's indentation.
- `Enter` on a bookmark opens it in a new tab and closes the editor, unless something is unsaved; on a folder it opens or closes the fold.

`:sort`, `:groupby`, `:dedup` and `:cleanurls` only rewrite the buffer, so you can check or undo the result; `:w` applies it. Sorting keeps tabs in their group and leaves pinned tabs at the top.

Tabs whose URL (ignoring the `#fragment`) appears on more than one line are marked `dup ×N`.

`q` closes the buffer, so it is not available for recording macros. Search and `:s` use JavaScript regular expressions, not Vim's: escape `?` and `+`, and note that `[^…]` also matches line breaks.

## The buffer

Each tab line is its title, a tab character, then its URL:

```
GitHub - foo/bar          https://github.com/foo/bar
## Research (blue)
    oil.nvim README       https://github.com/stevearc/oil.nvim
```

| Edit | Result on `:w` |
|---|---|
| Delete a tab line | Close the tab |
| Move a tab line | Move the tab |
| Indent a tab line (`>>`) | Add it to the group whose header is above it |
| Unindent a tab line (`<<`) | Remove it from its group |
| Edit `## Name (color)` | Rename or recolour the group; add `collapsed` to collapse it |
| New `## Name (color)` with indented tabs below | Create a group |
| Delete a header line | Its tabs join the group above |
| Edit the URL after the title (for example `$ciW`) | Load the new URL in that tab |
| Replace a line's text with a URL (`0C`) | Load that URL in the tab |
| A new line with a URL or domain | Open a tab |
| `yy` + `p` on a tab line | Duplicate the tab |

Colours: grey, blue, red, yellow, green, pink, purple, cyan, orange.

If the window is rearranged in Chrome while you have unsaved edits, `:w` refuses (`W11`) so it does not undo those changes; `:e!` reloads, `:w!` applies only your edits.

Browsers cannot rename tabs, so edited titles are ignored: the line is marked, the confirmation lists them, and the titles are restored after writing. Name a group instead. Edits that would change the hidden tab ID at the start of a line are refused. Pinned tabs must stay at the top and cannot be grouped.

Loading a new URL replaces the page in that tab; unsaved form input on it is lost, and it cannot be undone from Tabspoon (the tab's back button still works).

## Development

You need Node.js (see [.nvmrc](.nvmrc) and `engines` in `package.json`) and pnpm. With Corepack, the pnpm version in `packageManager` is used automatically.

```bash
corepack enable
pnpm install
pnpm dev
```

| Command | What it does |
|---|---|
| `pnpm dev` | Run Chrome with the extension and live reload |
| `pnpm build` | Production build in `.output/chrome-mv3` |
| `pnpm typecheck` | TypeScript check |
| `pnpm lint` | Biome lint |
| `pnpm test` | Unit tests: buffer model, rewrites, dialogs, and editor behaviour with real Vim keys (in jsdom) |
| `pnpm test:e2e` | Build a test variant into `.output-e2e/`, then run end-to-end tests in Chromium with the extension loaded; `HEADED=1` shows the window |
| `pnpm zip` | Build the zip for the Chrome Web Store |
| `pnpm media` | Write the store screenshots, `docs/media/demo.gif` and the social preview (needs ffmpeg; not run in CI) |

The end-to-end tests need Playwright's Chromium, installed once with:

```bash
pnpm exec playwright install chromium
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to add tests and send a change.

## Architecture

The code has four layers, each importing only from the ones before it:

- `src/core/`: pure TypeScript that turns a window's tabs (or the bookmark tree) into buffer text, parses edited text, and computes the list of actions to apply. It does not call browser APIs, so it is unit tested without a browser. A lint rule keeps it that way.
- `src/browser/`: reads tabs, groups and bookmarks through the `chrome.*` APIs and carries out a plan.
- `src/editor/`: the editor page, built on CodeMirror 6 and `@replit/codemirror-vim`: the tab and bookmark buffers, Ex commands, dialogs and the write flow. A small patch to the Vim library (in `patches/`) makes linewise operators aware of folds and fixes `iW` on URLs and `:m0`.
- `entrypoints/`: the background script (shortcut, toolbar icon, popup window), the settings page, and the editor page's HTML, which starts `src/editor`.

The full design, including the buffer format and what each edit does on `:w`, is in [docs/design.md](docs/design.md).

## Credits

The idea of editing a listing as a buffer and writing it to apply the changes comes from [oil.nvim](https://github.com/stevearc/oil.nvim) by Steven Arcangeli. The name is a nod to it: a tablespoon of oil. Tabspoon is not affiliated with or endorsed by oil.nvim or its authors.

## Privacy

Tabspoon makes no network requests and collects no data. Tabs, bookmarks and settings stay in your browser. See [PRIVACY.md](PRIVACY.md).

## License

[MIT](LICENSE)
