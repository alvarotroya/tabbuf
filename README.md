# tabbuf

Edit your browser tabs as a text buffer with Vim keys, then write the buffer to apply the changes, as oil.nvim does for directories.

```
Inbox (3) - Mail
## Research (blue)
    oil.nvim README
    Vimium wiki
Release notes
```

Delete a line to close a tab, move lines to reorder, indent under a `## header` to group, edit a header to rename or recolour a group, add a URL line to open a tab. Nothing happens until `:w`, which lists the changes and asks for confirmation.

## Install for development

```bash
pnpm install
pnpm build
```

Then open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select `.output/chrome-mv3`. For live reloading while you work, run `pnpm dev`.

## Open it

- Shortcut `Alt+Shift+O` (Option+Shift+O on macOS). Change it in `chrome://extensions/shortcuts`.
- The toolbar icon.
- The page `chrome-extension://<extension id>/manager.html`, which you can bookmark. Opened this way it edits the window it is in, and lists itself as "this page".

The shortcut and icon open a floating popup. It closes when it loses focus, unless it has unsaved changes.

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
| `g?` | Help |

`q` closes the buffer, so it is not available for recording macros.

## The buffer

| Edit | Result on `:w` |
|---|---|
| Delete a tab line | Close the tab |
| Move a tab line | Move the tab |
| Indent a tab line (`>>`) | Add it to the group whose header is above it |
| Unindent a tab line (`<<`) | Remove it from its group |
| Edit `## Name (color)` | Rename or recolour the group; add `collapsed` to collapse it |
| New `## Name (color)` with indented tabs below | Create a group |
| Delete a header line | Its tabs join the group above |
| A new line with a URL or domain | Open a tab |
| `yy` + `p` on a tab line | Duplicate the tab |

Colours: grey, blue, red, yellow, green, pink, purple, cyan, orange.

If the window is rearranged in Chrome while you have unsaved edits, `:w` refuses (`W11`) so it does not undo those changes; `:e!` reloads, `:w!` applies only your edits.

Tab titles cannot be edited (browsers do not allow renaming tabs); put the tab in a named group instead. Pinned tabs must stay at the top and cannot be grouped.

## Development

| Command | What it does |
|---|---|
| `pnpm dev` | Run Chrome with the extension and live reload |
| `pnpm test` | Unit tests for the buffer model |
| `pnpm test:e2e` | Build, then run end-to-end tests in Chromium with the extension loaded |
| `pnpm typecheck` | TypeScript check |
| `pnpm zip` | Build the zip for the Chrome Web Store |

The design is in [docs/design.md](docs/design.md).
