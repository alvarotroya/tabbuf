# Tabspoon: design

Edit the tabs of a browser window as a text buffer with Vim keys, then write the buffer to apply the changes, the way oil.nvim does for directories.

## Goals

- Manage the tabs of one window from the keyboard: close, reorder, group, ungroup, rename and recolour groups, open and duplicate tabs.
- Work entirely inside the browser. No terminal, no Neovim, no native helper.
- Nothing changes until the buffer is written (`:w`); a confirmation dialog lists every action first.
- Chrome and Firefox desktop from the same code (Manifest V3, built with WXT). Browser differences stay in `src/browser/`.
- Quality good enough for the Chrome Web Store and Firefox Add-ons.

## Non-goals for the MVP

- Bookmarks (planned as a second view using the same model: folders instead of groups).
- Other windows than the current one.
- Renaming individual tabs. Browsers have no API for it; groups carry the names.
- Changing a tab's pinned state.

## How it opens

| Way | Result |
|---|---|
| Keyboard shortcut (default `Alt+Shift+O`, changeable in `chrome://extensions/shortcuts`) | Tab mode: opens the window's editor tab, or switches to it; in the editor it closes it. Popup mode: a floating popup for the focused window |
| Toolbar icon | Same as the shortcut |
| URL `chrome-extension://<extension id>/manager.html` (bookmarkable) | An editor for the window the page is open in |

Tab mode is the default; popup mode is a setting. In tab mode the editor tab is created at the end of the window (so it never joins a group) and is not listed in the buffer. It remembers the tab it was opened from: the cursor starts there, and `q` returns there. `Enter` switches to the tab under the cursor and closes the editor.

In popup mode, if a popup is already open, it is focused and switches to the new window unless it has unsaved changes. The popup closes when it loses focus, unless it has unsaved changes.

Chrome's global shortcuts take priority over page keys, and Vimium does not run inside extension pages, so the two do not conflict.

## Settings and themes

Stored in `chrome.storage.local`: open in tab or popup, theme, custom CSS, line spacing (comfortable or compact), which view is used (titles, URLs or both; separately for tab and popup; `gd` and `gD` change it), whether simple writes skip the confirmation, and whether the first-run help was shown. All colours and sizes are CSS variables (`--tb-*`, defined in `src/styles/themes.css`); themes set them per `data-theme` on the root element, and the custom CSS is a `<style>` element applied after the theme. Open editors and the options page update live when settings change, including changes made from the editor (`gd`, `gD`, `:colorscheme`).

## Buffer format

```
GitHub - foo/bar          https://github.com/foo/bar
## Research (blue)
    oil.nvim README       https://github.com/stevearc/oil.nvim
    Vimium wiki           https://github.com/philc/vimium/wiki
Amazon cart               https://amazon.com/cart
```

- One line per tab, in tab-strip order: title, a tab character, URL. The tab character is drawn as padding so URLs line up in a column; duplicate badges sit in that padding. Favicons are decorations.
- Three views: titles and URLs, titles only, URLs only. `gd` (or `:set urls` / `:set nourls`) shows or hides URLs, `gD` (or `:set titles` / `:set notitles`) titles; turning off the only field shown turns the other on. Switching is one undoable rewrite of the text, and a hidden field is not in the text at all, so search and substitution only see what is on screen. A field that was edited stays on its line in either view; lines with an edited URL are marked `~`.
- In the URL view a line is `/id URL`, and the title is drawn after it in grey as a decoration that commands and search do not see. A changed line loads its URL on `:w`; text that is not a URL is an error. The view in use is read from the buffer's unedited lines, so undoing a switch also switches back; it is shown in the status line and remembered per kind of editor.
- The editor is as wide as its longest line, between `--tb-min-width` and `--tb-max-width`, and centred. Titles pad to a common column as wide as the longest title, limited by the window (room is kept for URLs) and by `--tb-title-width` (80 characters); a longer title pushes its own URL further right, and lines wider than the window scroll sideways.
- Each existing tab or group line starts with a hidden ID (`/123 ` for tab 123, `/g45 ` for group 45), concealed like in oil. The cursor never lands inside it; `b` at the start of a title continues to the previous line. Edits that cut into an ID, or type text in front of it, are refused, because a changed ID would point the line at another tab. Edits that take the whole line (`dd`, `cc`) are fine. An edit made of many changes, such as `:%s/1/2/g`, keeps the changes outside IDs and drops the rest, with a message saying how many.
- A group is a header line `## Name (color)` followed by indented tab lines. An indented line belongs to the nearest header above it; an unindented line is ungrouped. Use `>>` and `<<` to move tabs in and out of a group.
- Chrome groups are contiguous. If an unindented line sits between tabs of the same group, the group's tabs are gathered at the position of its first tab, so the unindented tab ends up before or after the group.
- New lines are marked `+ new tab` or `new group` until written.
- Collapsed groups show `(color, collapsed)`.
- Pinned tabs are marked with a pin and must stay at the top.
- Blank lines are ignored.

## What `:w` does

| Edit | Action |
|---|---|
| Delete a tab line | Close the tab |
| Move a tab line | Move the tab |
| Indent a tab line under a header | Add it to that group |
| Unindent a tab line | Remove it from its group (it moves out of the group's block) |
| Edit a header's name | Rename the group |
| Edit the colour or `collapsed` in a header | Recolour, collapse or expand the group |
| Add a new `## Name (color)` header with indented tabs under it | Create a group |
| Delete a header line | Its tabs join the group directly above, or it is an error if there is none |
| Delete a header and all its tabs | Close those tabs |
| Edit the URL after a tab's title | Load the new URL in that tab |
| Replace a tab line's text with a URL | Load that URL in the tab |
| A new line with a URL or domain, or `title<Tab>url` | Open a tab there |
| Paste a copied tab line, keeping the original | Duplicate the tab |

How a tab line is read: it is first compared with how it was rendered, and an unchanged line needs no checks (so a tab with an odd URL, such as `data:`, never blocks a write). Otherwise it is split at its last tab character. A line with an ID and no URL field keeps its URL, unless its whole text is now a URL. A pasted copy of a line duplicates the tab, or opens its URL if that was edited. A changed title is ignored: the line shows a note, the dialog lists it under "Ignored", and the title is restored after writing (also when nothing else changed).

These are rejected with an error shown on the line, and nothing is applied:

- an edited URL that is not a valid URL, or an emptied one;
- an indented line with no header above it;
- a new header with no tabs under it;
- an unknown colour;
- a new line that is not a URL;
- a pinned tab below an unpinned one or inside a group.

Valid colours are Chrome's: grey, blue, red, yellow, green, pink, purple, cyan, orange.

## Confirmation

After `:w`, a dialog lists the actions grouped by type (close, open, load a new URL with the tab's current and new URL, duplicate, move, group changes, ignored title edits), with a warning when tabs load new pages. `y`, `Enter` with no button focused, or the Apply button applies them; `n`, `q`, `Esc` or Cancel returns to the buffer unchanged. Held keys are ignored, so the Enter that ran `:w` cannot confirm too. `j`/`k`, `Ctrl-D`/`Ctrl-U` scroll long lists. Tab and Shift-Tab cycle through the dialog buttons; Enter or Space activates the focused button. Select text in the change list and use Ctrl-C (Cmd-C on macOS) to copy it.

With "confirm: only when tabs close, open or load" set, writes that only move tabs or change groups apply without the dialog.

After a failed `:w` the cursor moves to the first error; error lines have a red edge and an `E:` note. After applying, the buffer is re-read from the browser and any action that failed is reported: one in the message line, several as a list in a dialog. Firefox refuses to open privileged pages (`about:` pages other than `about:blank`, `chrome:`, `chrome-extension:`, `file:`, `view-source:`) from an extension, so in Firefox a line with such a URL is an error while planning, before anything is applied.

## Keys

All of Vim's editing keys work through the CodeMirror Vim mode (counts, text objects, registers, visual mode, `.`, undo). Extra keys in normal mode:

| Key | Action |
|---|---|
| `Enter` | Switch to the tab under the cursor and close the popup |
| `:w` | Write (confirm and apply) |
| `:w!` | Write even if the window was rearranged meanwhile |
| `:q`, `q` | Close; refused if there are unsaved changes (`q` therefore does not record macros) |
| `:wq` | Write, then close |
| `:q!` | Close and discard changes |
| `Ctrl-L` | Reload the buffer from the browser (refused with unsaved changes) |
| `:e!` | Discard changes and reload |
| `g?`, `:h` | Help (also shown on first use) |
| `gd` | Show or hide URLs |
| `gD` | Show or hide titles (the URL view) |
| `Tab`, `Ctrl-N`, `Ctrl-P` on the `:` line | Complete commands and arguments, with a list of matches and descriptions; with the list closed, `Ctrl-N`/`Ctrl-P` open it (unlike Vim, where they recall history; `Up`/`Down` do that) |
| `:set nu`, `:set rnu` | Line numbers, relative line numbers |

## Commands that rewrite the buffer

These change only the text; the usual `:w` applies them. Each is one undo step.

- `:sort[!] [title|url|domain]`: sorts runs of tab lines with the same indentation between headers, blank lines and pinned tabs, so no tab changes group. Case-insensitive, numbers in natural order. With a range, only those lines.
- `:groupby domain`: ungrouped, unpinned tabs on http(s) pages are grouped by host (without `www.`). A domain needs two tabs, or a group of that name already in the buffer, which then gets the tabs. A new group is placed at its first tab; Chrome picks its colour.
- `:dedup`: of tab lines whose URL (without fragment) repeats, keeps the pinned one, else the active one, else the first. With a range, only duplicates within it.

- `:cleanurls`: removes tracking parameters (`utm_*`, `fbclid`, `gclid`, …) from URLs, writing the cleaned URL on the line even when URLs are hidden.
- `:m {address}`, `:t {address}` / `:co`: move or copy the line (or range) below an address: `0`, `N`, `.`, `$`, optionally with `+n` / `-n`. Moving lines into themselves is refused (`E134`). Copied tab lines duplicate their tabs on `:w`.

Tabs whose URL appears on more than one line are marked `dup ×N`; the mark updates as you edit.

Search and `:s` use JavaScript regular expressions (the Vim library's default). An invalid pattern shows an error and leaves the buffer as it was.

## Changes made outside the buffer

The extension watches tab events. When the buffer has no unsaved changes, it is re-rendered (keeping the cursor on the same tab), but not in the middle of a Vim command: with the `:` or `/` prompt open, or an operator or count typed, the re-render waits until Vim is idle again. Changes made while a write is running, including while its confirmation is open, mark the buffer as changed until the reload after the write. When it has unsaved changes, the status line shows that the window has changed, and `:w` refuses with `W11` if tabs were reordered, pinned or regrouped, or groups renamed, recoloured or collapsed; `:e!` reloads and `:w!` applies anyway. Tabs opened or closed meanwhile do not block a write: closed ones are skipped and reported, new ones keep their place. A re-render clears undo history, since undo across it would edit the wrong lines.

## Applying a plan

1. Open and duplicate tabs.
2. Close tabs (after opening, so the window never runs out of tabs; still-present ones only).
3. Load new URLs in tabs whose URL was edited.
4. Ungroup, move and group in rounds until the window matches. Tabs are placed relative to each other, so tabs outside the plan keep their place.
5. Update group names, colours and collapsed state, only where they differ from the rendered state.
6. Re-activate the previously active tab; close the manager's own tab last if its line was deleted.

If every line is deleted, the dialog warns that the window closes.

## Architecture

The code has four layers. Each may import from the layers above it, never from the ones below.

```
core → browser → editor → entrypoints
```

```
src/core/            pure TypeScript, unit tested, no browser APIs (enforced by Biome)
  types.ts           window, tab and group state; line errors
  render.ts          window state -> buffer text
  parse.ts           buffer text -> lines with IDs, indentation, headers, errors
  plan.ts            (rendered state, parsed buffer) -> list of actions or errors
  transforms.ts      buffer rewrites: :sort, :groupby, :dedup, :cleanurls, :m, :t, view switch
  bookmarks/         the same for the bookmark buffer
    types.ts         tree nodes, rendered buffer
    tree.ts          find nodes and folders, folder paths
    render.ts        tree -> buffer text
    parse.ts         buffer line -> node line; read an edited line
    plan.ts          (rendered tree, buffer) -> bookmark API calls or errors
    journal.ts       save removed subtrees, turn them back into lines (:undowrite)
    export.ts        bookmarks HTML file (:export)
    transforms.ts    :sort, :dedup, :cleanurls in the bookmark buffer
src/browser/         browser API calls
  platform.ts        what differs between Chrome and Firefox: favicons, URLs Firefox will not open, shortcut settings, the bookmarks permission
  tabsApi.ts         the chrome.tabs and chrome.tabGroups calls, as an interface unit tests fake
  state.ts           read a window's tabs and groups
  apply.ts           carry out a plan
  bookmarks.ts       read the bookmark tree, apply a bookmark plan, keep the journal
  popup.ts           the popup's window ID in session storage
src/editor/          the editor page: CodeMirror 6 + @replit/codemirror-vim
  state.ts           EditorApp: all state the page changes, passed to every function
  start.ts           startup: settings, window, Vim commands, listeners
  setup.ts           the CodeMirror extensions both buffers share
  vim.ts             wire Vim to a state; swapState for buffer switches and reloads
  status.ts          status line
  dialogs.ts         message line, confirmation and help dialogs
  cursor.ts          cursor positions across re-renders; rewrite as one undo step
  buffers.ts         switch between the tab and bookmark buffers
  write.ts           :w and :wa for the tab buffer: plan, confirm, apply
  close.ts           q, Enter on a line, and moving the popup to another window
  exCommands.ts      Ex commands, options and key mappings
  commandLine.ts     completion on the : line
  watch.ts           re-render or mark stale when the window changes
  complete.ts        what to complete (pure)
  ui.ts              dialog keys, change lists, messages (pure)
  folding.ts         indentation folds and za/zo/zc/zR/zM
  undoGroups.ts      one insert, one undo step
  tabs/              tab buffer: model (modified, view, stats), buffer (reload, views), decorations
  bookmarks/         bookmark buffer: buffer (the second buffer behind :e bookmarks), decorations
src/settings.ts      settings in chrome.storage.local
src/themes.ts        themes
entrypoints/         page HTML, CSS and startup code
  background.ts      shortcut, toolbar icon, popup window management
  manager/           editor page HTML and CSS; main.ts calls startEditor()
  options/           settings page
```

`src/core` may not import `src/browser`, `src/editor`, `src/settings`, CodeMirror or WXT, and may not use the `chrome` global; `pnpm lint` fails if it does. Biome also rejects import cycles anywhere.

Permissions: `tabs`, `tabGroups`, `favicon`, `storage` (settings, the bookmark journal, and the popup's window ID in session storage). `bookmarks` is optional and requested on the first `:e bookmarks`, so installing shows no bookmark warning. No host permissions, no content scripts, no network access. The extension pages' content security policy (`wxt.config.ts`) allows only the extension's own files and `data:` URLs, so custom CSS cannot send tab titles or URLs to a server through attribute selectors and remote images.

## Bookmark buffer

`:e bookmarks` puts a second buffer in the same editor; the tab buffer's state is parked, with its undo history, and comes back with `:e tabs` or `Ctrl-^`. Vim registers are shared, so `yy` in one buffer and `]p` in the other converts lines: a tab line becomes a bookmark, a bookmark line opens a tab, a group header becomes a folder and the reverse.

- Lines: `/b123 ` hidden prefix, then `title<TAB>url` like tabs; folders end in `/`. Depth is indentation, 4 spaces per level. Depth 0 is the top folders, which the browser does not let us change. Bookmark ids are digits in Chrome and 12-character GUIDs in Firefox (`/btoolbar_____ `); `src/core/ids.ts` holds the id grammar for every buffer.
- Firefox separators render as `/b<id> ---`. They can be moved and deleted, not edited or copied, and `:sort` sorts the lines between two separators on their own. `:undowrite` does not bring them back.
- A plan has creates (at the end of their parent), the children order of each changed folder (applied by moving each child to its index, parents first), updates (title, URL) and removals (only the top-most of a deleted subtree).
- Deleting a folder: allowed when its contents are deleted with it, which is what `dd` on a closed fold does. Deleting an open folder's line while its children stay is an error; otherwise they would land in the folder above without the user meaning to.
- Before removing, the subtree is saved with `getSubTree` to a journal in `storage.local` (last 20 writes). When the journal cannot be saved, for example because storage is full after deleting a very large folder, older entries are dropped and the user is told; only if the new entry alone cannot be saved is nothing deleted. `:undowrite` turns the latest entry back into new lines in the buffer; the user writes them like any other edit. Restored bookmarks get new IDs and dates; Chrome has no way to keep them.
- Folding is CodeMirror's `foldService` by indentation. `zM` folds every level, where CodeMirror's `foldAll` folds only the outermost ranges. Vim's linewise operators did not know about folds; the patch below lets them treat a closed fold as one line, as Vim does.
- Top folders with the same name (account and device bookmarks, Chrome 134+) are labelled from the `syncing` field; older Chrome shows them without labels.

## Testing

- Unit tests (Vitest) for render, parse, plan and the buffer rewrites; for applying a plan, against a fake window (`tests/unit/fakes.ts`); for the dialogs, messages and title column (`src/editor/ui.ts`); and, in jsdom, for the editor itself: Vim keys on URLs, hidden-ID protection, cursor clamping and decorations.
- `@replit/codemirror-vim-core` is patched (`patches/`): its `iW`/`aW` looked for a word character first, so a WORD ending in a symbol, like most URLs, jumped to the next line; it read `:m0` as a command named `m0`, where Vim command names are letters only; and linewise operators (`dd`, `yy`, `>>`, `V`), puts (`p`, `]p`) and `o` ignored closed folds. The editor sets `cm.foldedEnd`, which the patched code uses to extend a line to the end of its fold, and `cm.openLineIndent`, which gives `o` and `O` the new line's indentation: one level deeper after an open folder or group header.
- `src/editor/undoGroups.ts` makes one insert one undo step, and a change (`cw`) one step with what it deleted. CodeMirror's history starts a new step after any cursor move, and the Vim library moves the cursor between deleting and inserting.
- Every editor state swap (buffer switch, reload) goes through `swapState` in `src/editor/vim.ts`: it closes Vim's `:` panel, drops the old adapter's jump positions, and wires Vim to the new adapter. Without it, a parked buffer with an open panel crashed the panel, and jumps pointed into the other buffer.
- End-to-end tests (Playwright with Chromium and the built extension loaded): open tabs, drive the editor with Vim keys, write, and check the real tab state. A subset runs in Firefox too, through a small driver interface (`tests/e2e/driver.ts`) implemented with Playwright and with WebdriverIO.
