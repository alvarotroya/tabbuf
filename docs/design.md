# tabbuf: design

Edit the tabs of a browser window as a text buffer with Vim keys, then write the buffer to apply the changes, the way oil.nvim does for directories. Working name; to be settled before the Chrome Web Store listing.

## Goals

- Manage the tabs of one window from the keyboard: close, reorder, group, ungroup, rename and recolour groups, open and duplicate tabs.
- Work entirely inside the browser. No terminal, no Neovim, no native helper.
- Nothing changes until the buffer is written (`:w`); a confirmation dialog lists every action first.
- Chrome first (Manifest V3, built with WXT). Firefox later from the same code.
- Quality good enough for the Chrome Web Store.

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

Stored in `chrome.storage.local`: open in tab or popup, theme, custom CSS. All colours and sizes are CSS variables (`--tb-*`, defined in `src/styles/themes.css`); themes set them per `data-theme` on the root element, and the custom CSS is a `<style>` element applied after the theme. Open editors update live when settings change.

## Buffer format

```
GitHub - foo/bar                       github.com/foo/bar
## Research (blue)
    oil.nvim README                    github.com/stevearc/oil.nvim
    Vimium wiki                        github.com/philc/vimium/wiki
Amazon cart                            amazon.com/cart
```

- One line per tab, in tab-strip order. The title is text; the URL (shown dimmed on the right) and favicon are decorations and cannot be edited.
- Each existing tab or group line starts with a hidden ID (`/123 ` for tab 123, `/g45 ` for group 45), concealed like in oil. The cursor never lands inside it.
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
| A new line with a URL or domain | Open a tab there |
| Paste a copied tab line, keeping the original | Duplicate the tab |

These are rejected with an error shown on the line, and nothing is applied:

- editing a tab's title;
- an indented line with no header above it;
- a new header with no tabs under it;
- an unknown colour;
- a new line that is not a URL;
- a pinned tab below an unpinned one or inside a group.

Valid colours are Chrome's: grey, blue, red, yellow, green, pink, purple, cyan, orange.

## Confirmation

After `:w`, a dialog lists the actions grouped by type (close, open, duplicate, move, group changes). `y` or `Enter` applies them; `n`, `q` or `Esc` returns to the buffer unchanged. After applying, the buffer is re-read from the browser and any action that failed is reported.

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
| `g?` | Help |

## Commands that rewrite the buffer

These change only the text; the usual `:w` applies them. Each is one undo step.

- `:sort[!] [title|url|domain]`: sorts runs of tab lines with the same indentation between headers, blank lines and pinned tabs, so no tab changes group. Case-insensitive, numbers in natural order. With a range, only those lines.
- `:groupby domain`: ungrouped, unpinned tabs on http(s) pages are grouped by host (without `www.`). A domain needs two tabs, or a group of that name already in the buffer, which then gets the tabs. A new group is placed at its first tab; Chrome picks its colour.
- `:dedup`: of tab lines whose URL (without fragment) repeats, keeps the pinned one, else the active one, else the first. With a range, only duplicates within it.

Tabs whose URL appears on more than one line are marked `dup ×N`; the mark updates as you edit.

## Changes made outside the buffer

The extension watches tab events. When the buffer has no unsaved changes, it is re-rendered (keeping the cursor on the same tab). When it has unsaved changes, the status line shows that the window has changed, and `:w` refuses with `W11` if tabs were reordered, pinned or regrouped, or groups renamed, recoloured or collapsed; `:e!` reloads and `:w!` applies anyway. Tabs opened or closed meanwhile do not block a write: closed ones are skipped and reported, new ones keep their place. A re-render clears undo history, since undo across it would edit the wrong lines.

## Applying a plan

1. Open and duplicate tabs.
2. Close tabs (after opening, so the window never runs out of tabs; still-present ones only).
3. Ungroup, move and group in rounds until the window matches. Tabs are placed relative to each other, so tabs outside the plan keep their place.
4. Update group names, colours and collapsed state, only where they differ from the rendered state.
5. Re-activate the previously active tab; close the manager's own tab last if its line was deleted.

If every line is deleted, the dialog warns that the window closes.

## Architecture

```
src/core/       pure TypeScript, unit tested, no browser APIs
  render.ts     window state -> buffer text
  parse.ts      buffer text -> lines with IDs, indentation, headers, errors
  plan.ts       (rendered state, parsed buffer) -> list of actions or errors
src/browser/    Chrome API calls
  state.ts      read a window's tabs and groups
  apply.ts      carry out a plan
entrypoints/
  background.ts       shortcut, toolbar icon, popup window management
  manager/            the editor page (CodeMirror 6 + @replit/codemirror-vim)
```

Permissions: `tabs`, `tabGroups`, `favicon`, `storage` (settings, and the popup's window ID in session storage). No host permissions, no content scripts, no network access.

## Testing

- Unit tests (Vitest) for render, parse and plan.
- End-to-end tests (Playwright with Chromium and the built extension loaded): open tabs, drive the editor with Vim keys, write, and check the real tab state.
