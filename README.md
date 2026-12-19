<div align="center">

<img src="tools/icon.svg" width="96" height="96" alt="Tabspoon icon">

# Tabspoon

**Edit your browser tabs as a text buffer with Vim keys. `:w` applies the changes.**

[![CI](https://github.com/alvarotroya/tabspoon/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/alvarotroya/tabspoon/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/alvarotroya/tabspoon)](LICENSE)
[![Latest release](https://img.shields.io/github/v/release/alvarotroya/tabspoon)](https://github.com/alvarotroya/tabspoon/releases/latest)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/alvarotroya/tabspoon/badge)](https://scorecard.dev/viewer/?uri=github.com/alvarotroya/tabspoon)
<!-- Store badge, once published. Keep at most four badges: drop the release badge when adding it.
[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/<extension-id>)](https://chromewebstore.google.com/detail/<extension-id>)
-->

[Install](#install) · [Quick start](#quick-start) · [Reference](#reference) · [FAQ](#faq) · [Contributing](#contributing)

<img src="docs/media/demo.gif" width="900" alt="Tabspoon moving a tab into a group, renaming the group and applying the change with :w">

</div>

Tabspoon shows the tabs of a window as lines of text in a Vim editor. Delete a line to close a tab, move lines to reorder tabs, indent lines under a header to group them, and type a URL to open a tab. Nothing changes until you write the buffer with `:w`, which lists every change and asks for confirmation.

It is for people who use Vim keys and keep many tabs open. The idea comes from [oil.nvim](https://github.com/stevearc/oil.nvim), which does the same for directories in Neovim.

## Contents

- [Features](#features)
- [Install](#install)
- [Quick start](#quick-start)
- [Reference](#reference)
  - [Buffer format](#buffer-format)
  - [Commands](#commands)
  - [Keys](#keys)
  - [Bookmark buffer](#bookmark-buffer)
  - [Settings and themes](#settings-and-themes)
- [FAQ](#faq)
- [Privacy and permissions](#privacy-and-permissions)
- [Contributing](#contributing)
- [Acknowledgements](#acknowledgements)
- [License](#license)

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>Tabs as text</h3>
      <p>One line per tab: favicon, title and URL. Close, move, group, duplicate and open tabs with ordinary Vim edits. Duplicate URLs are marked <code>dup ×N</code>.</p>
    </td>
    <td width="50%"><img src="store/screenshots/2-tab-buffer.png" alt="The tab buffer with two tab groups and duplicate marks"></td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Review before applying</h3>
      <p><code>:sort</code>, <code>:groupby domain</code>, <code>:dedup</code> and <code>:cleanurls</code> rewrite the buffer only. <code>:w</code> lists the changes by kind and applies them when you press <kbd>y</kbd>.</p>
    </td>
    <td width="50%"><img src="store/screenshots/1-grouping.png" alt="The confirmation dialog listing a closed tab, two tabs moved into a new group and a renamed group"></td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Bookmarks too</h3>
      <p><code>:e bookmarks</code> opens your bookmarks as an indented buffer with folders and folding. Rename, move, sort and delete them, and copy lines between tabs and bookmarks.</p>
    </td>
    <td width="50%"><img src="store/screenshots/3-bookmark-buffer.png" alt="The bookmark buffer with folders, one of them folded"></td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>Themes and views</h3>
      <p>18 themes plus system light/dark, and your own CSS. <kbd>g</kbd><kbd>d</kbd> hides or shows URLs, <kbd>g</kbd><kbd>D</kbd> shows only URLs.</p>
    </td>
    <td width="50%"><img src="store/screenshots/4-theme-titles-only.png" alt="The tab buffer in the Gruvbox Light theme with titles only"></td>
  </tr>
</table>

Also: it works on every page, including `chrome://` pages and the new-tab page, and does not get in the way of Vimium. It runs as a tab or as a floating popup window. It makes no network requests.

## Install

Tabspoon needs Chrome 104 or later, or Firefox 142 or later on desktop. Firefox for Android has no bookmarks or tab groups, so it is not supported. Tabspoon is not in the Chrome Web Store or on Firefox Add-ons yet.

<!-- Once published:
| Store | Link |
|---|---|
| Chrome Web Store | https://chromewebstore.google.com/detail/<extension-id> |
| Firefox Add-ons | https://addons.mozilla.org/firefox/addon/<addon-slug>/ |
-->

**From a release** (once the first one is published). Download `tabspoon-<version>-chrome.zip` from the [latest release](https://github.com/alvarotroya/tabspoon/releases/latest) and unzip it. Open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the unzipped folder. Each release also has `SHA256SUMS` and a build provenance attestation:

```bash
sha256sum -c SHA256SUMS
gh attestation verify tabspoon-<version>-chrome.zip --repo alvarotroya/tabspoon
```

In Firefox, download `tabspoon-<version>-firefox.zip`, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select the zip. Firefox removes a temporary add-on when it closes; the Firefox Add-ons listing will install it for good.

**From source.** You need Node.js and pnpm (see [Contributing](#contributing)):

```bash
pnpm install
pnpm build           # Chrome: .output/chrome-mv3
pnpm build:firefox   # Firefox: .output/firefox-mv3
```

Then load the folder as above: **Load unpacked** in Chrome, or **Load Temporary Add-on** with its `manifest.json` in Firefox. [BUILDING.md](BUILDING.md) explains how to check that a release matches its sources.

## Quick start

1. Press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>O</kbd> (<kbd>Option</kbd>+<kbd>Shift</kbd>+<kbd>O</kbd> on macOS), or click the toolbar icon. The editor opens as a tab at the end of the window, with the cursor on the tab you came from. Help opens the first time; <kbd>g</kbd><kbd>?</kbd> shows it again. Use **Close** or <kbd>Esc</kbd> to dismiss it.
2. Edit the lines. Say the buffer is:

   ```
   Inbox (3) - Mail          https://mail.example.com/inbox
   Release notes             https://example.com/releases
   ## Research (blue)
       oil.nvim              https://github.com/stevearc/oil.nvim
       Vim help: motion.txt  https://vimhelp.org/motion.txt.html
   Weather - Berlin          https://weather.example.com/berlin
   ```

   On `Release notes`, press <kbd>d</kbd><kbd>d</kbd> to cut it. Move to the `## Research` line and press <kbd>p</kbd>, then <kbd>></kbd><kbd>></kbd> to indent it into the group. On the header, <kbd>w</kbd><kbd>c</kbd><kbd>i</kbd><kbd>w</kbd> `Docs` <kbd>Esc</kbd> renames the group. On `Weather - Berlin`, <kbd>d</kbd><kbd>d</kbd> marks that tab to close.
3. Type `:w` and press <kbd>Enter</kbd>. A dialog lists the changes: one tab closed, one moved into the group, the group renamed. Press <kbd>y</kbd> to apply or <kbd>n</kbd> to go back to editing.
4. Press <kbd>Enter</kbd> on a line to switch to that tab, or <kbd>q</kbd> to close the editor and return to where you were.

If you change your mind before `:w`, <kbd>u</kbd> undoes edits and `:e!` reloads the window as it is.

## Reference

### Buffer format

Each tab is one line: its title, a tab character, then its URL. A group is a `## Name (color)` header with its tabs indented below it. Every line also starts with a hidden ID that ties it to its tab; the editor conceals it and refuses edits that would change it.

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

Group colours: grey, blue, red, yellow, green, pink, purple, cyan, orange.

<details>
<summary>Rules and limits</summary>

- Browsers cannot rename tabs, so edited titles are ignored. The line is marked, the confirmation lists it, and the title is restored after writing. Name a group instead.
- Pinned tabs must stay at the top and cannot be grouped.
- If the window is rearranged in Chrome while you have unsaved edits, `:w` refuses (`W11`) so it does not undo those changes. `:e!` reloads; `:w!` applies only your edits.
- Loading a new URL replaces the page in that tab. Unsaved form input on it is lost, and it cannot be undone from Tabspoon (the tab's back button still works).
- `:sort`, `:groupby`, `:dedup` and `:cleanurls` only rewrite the buffer, so you can check or undo the result before `:w`. Sorting keeps tabs in their group and leaves pinned tabs at the top.

</details>

### Commands

| Command | What it does |
|---|---|
| `:w` | Review and apply the changes |
| `:w!` | Apply even though the window was rearranged since the buffer was loaded |
| `:wq`, `:x` | Apply, then close |
| `:wa` | Apply the changes in both the tab and the bookmark buffer |
| `:q` / `:q!` | Close; refused with unsaved changes / discard them and close |
| `:e!` | Discard changes and reload |
| `:sort`, `:sort!` | Sort by title, or in reverse. `:sort url` and `:sort domain` sort by those. With a range (`:'<,'>sort` from visual mode) only those lines |
| `:groupby domain` | Put ungrouped tabs that share a domain into one group per domain |
| `:dedup` | Delete duplicate tab lines, keeping the pinned tab, else the active one, else the first. Works on a range |
| `:cleanurls` | Remove tracking parameters (`utm_*`, `fbclid`, `gclid`, …) from URLs. Works on a range |
| `:m {address}`, `:t {address}` | Move or copy lines below an address (`0`, `N`, `.`, `$`, `+N`, `-N`). Copying a tab line duplicates the tab |
| `:g/pattern/d`, `:v/pattern/d` | Close the tabs whose line matches, or all others |
| `:e bookmarks`, `:bm` | Open the bookmark buffer. `:e bookmarks/Work` edits one folder |
| `:e tabs`, `:e #` | Back to the tab buffer, or to the other buffer |
| `:undowrite` | Put back the bookmarks the last write deleted |
| `:export` | Save the bookmarks as an HTML file other browsers can import |
| `:set urls` / `:set titles` | Show or hide URLs / titles (`no` turns them off) |
| `:set nu`, `:set rnu` | Line numbers, relative line numbers |
| `:colorscheme {name}` | Switch theme; without a name, list them |
| `:options` | Open the settings |
| `:h` | Help |

On the `:` line, <kbd>Tab</kbd>, <kbd>Shift</kbd>+<kbd>Tab</kbd>, <kbd>Ctrl</kbd>+<kbd>N</kbd> and <kbd>Ctrl</kbd>+<kbd>P</kbd> complete commands and arguments; <kbd>Esc</kbd> closes the list. On Windows and Linux, Chrome keeps <kbd>Ctrl</kbd>+<kbd>N</kbd> for a new window.

### Keys

All Vim editing works: counts, text objects, registers, visual mode, `.`, undo. These keys are added:

| Key | Action |
|---|---|
| <kbd>Enter</kbd> | Go to the tab under the cursor. On a bookmark, open it; on a folder, open or close the fold |
| <kbd>q</kbd> | Close the editor (refused with unsaved changes) |
| <kbd>Ctrl</kbd>+<kbd>L</kbd> | Reload from the browser |
| <kbd>g</kbd><kbd>d</kbd> | Show or hide URLs. Hiding keeps URLs you edited |
| <kbd>g</kbd><kbd>D</kbd> | Show only URLs (titles drawn in grey for reference), so `:s`, search and `:sort` see only URLs |
| <kbd>Ctrl</kbd>+<kbd>^</kbd> | Switch between the tab and bookmark buffers |
| <kbd>z</kbd><kbd>a</kbd>, <kbd>z</kbd><kbd>o</kbd>, <kbd>z</kbd><kbd>c</kbd>, <kbd>z</kbd><kbd>R</kbd>, <kbd>z</kbd><kbd>M</kbd> | Folds, in the bookmark buffer |
| <kbd>g</kbd><kbd>?</kbd> | Help |

Because <kbd>q</kbd> closes the editor, it is not available for recording macros. Search and `:s` use JavaScript regular expressions, not Vim's: escape `?` and `+`, and note that `[^…]` also matches line breaks.

### Bookmark buffer

`:e bookmarks` (or `:bm`) opens your bookmarks in a second buffer. Tabspoon asks for the bookmarks permission the first time. `:e tabs`, `:e #` or <kbd>Ctrl</kbd>+<kbd>^</kbd> go back. Each buffer keeps its unsaved edits, and `:wa` writes both.

```
Bookmarks bar/
    Work/
        Jira board      https://jira.example.com/
    Weather             https://weather.example.com/
```

<details>
<summary>How bookmark edits work</summary>

- A folder is a line ending in `/`. What is indented under it is inside it. `>>` and `<<` move lines in and out of folders. `o` on a folder opens a line inside it, or after it when the folder is closed.
- Unlike tabs, bookmarks and folders can be renamed by editing their text. `gd` and `gD` switch views as in the tab buffer.
- Folders below the top level start folded. `dd`, `yy` and `>>` on a closed folder take it with its contents.
- Deleting an open folder's line while its contents stay is refused, so they cannot fall into the folder above by accident. Unindent them first (`<`) to keep them.
- The top folders (Bookmarks bar, Other bookmarks) and bookmarks set by an administrator cannot be changed.
- Deleted bookmarks are saved first. `:undowrite` puts the last write's deletions back as new lines, which `:w` recreates (with new IDs and today's date). The last 20 writes are kept; if storage fills up, older ones are dropped and Tabspoon says so.
- `:sort` sorts within folders, folders first. `:dedup` keeps the first copy of each URL across all folders in the range. `:cleanurls` works as on tabs. `:export` saves a bookmarks HTML file; other browsers import its bookmarks bar as their bar.
- `yy` on a tab line and `]p` in the bookmark buffer bookmarks the tab. `]p` of a bookmark line in the tab buffer opens it, and of a folder, opens a tab group. `]p` puts lines at the cursor line's indentation.
- <kbd>Enter</kbd> on a bookmark opens it in a new tab and closes the editor, unless something is unsaved.

</details>

### Settings and themes

Open the settings with `:options`, from `chrome://extensions` in Chrome, or from `about:addons` in Firefox.

| Setting | Choices |
|---|---|
| Open the editor in | A tab in the current window, or a floating popup window |
| View | Titles and URLs, titles, or URLs; separately for tab and popup |
| Line spacing | Comfortable or compact |
| Confirm writes | Always, or only when tabs close, open or load a new URL |
| Theme | System light/dark, Light, Dark, Tokyo Night, Tokyo Night Day, Catppuccin Mocha, Catppuccin Latte, Kanagawa Wave, Rosé Pine, Rosé Pine Dawn, Gruvbox Dark, Gruvbox Light, One Dark, Everforest Dark, Nightfox, Dracula, Nord, Solarized Dark, Solarized Light |
| Custom CSS | Applied after the theme |

<details>
<summary>Custom CSS</summary>

Every colour and size is a CSS variable you can override, for example:

```css
:root {
  --tb-line-height: 2.2;
  --tb-max-width: 1200px;
  --tb-font: 'Iosevka', monospace;
}
```

The variables are listed on the settings page and in [src/styles/themes.css](src/styles/themes.css).

Custom CSS cannot load anything from the network: fonts must be installed locally, and images must be `data:` URLs.

</details>

## FAQ

<details>
<summary>How do I change the shortcut?</summary>

In Chrome, open `chrome://extensions/shortcuts` and change "Edit the tabs of the current window". In Firefox, open `about:addons`, choose the gear menu and **Manage Extension Shortcuts**. The settings page has a link to either.

</details>

<details>
<summary>Why did my edited tab title come back?</summary>

Browsers do not let extensions rename tabs. Tabspoon marks the edited line, lists it in the confirmation, and restores the title after writing. To label tabs, put them in a named group.

</details>

<details>
<summary>Why does <code>:w</code> say <code>W11</code>?</summary>

The window changed in Chrome (a tab opened, closed or moved) while you had unsaved edits. Writing now could undo those outside changes. `:e!` reloads and drops your edits; `:w!` applies your edits anyway. Without unsaved edits, the buffer follows the window on its own.

</details>

<details>
<summary>Can I bookmark the editor or open it without the shortcut?</summary>

Yes. Click the toolbar icon, or open `chrome-extension://<extension id>/manager.html`, which you can bookmark. There is one editor tab per window; the shortcut or <kbd>q</kbd> closes it again.

</details>

<details>
<summary>Does it work in Firefox?</summary>

Yes, Firefox 142 or later on desktop, with these differences:

- Firefox has no favicon service for extensions, so only open tabs show their favicon. Bookmarks, and tabs without one, show the first letter of the site.
- Firefox bookmark folders can hold separators. They show as `---` lines, which you can move or delete but not edit, copy or create.
- Bookmark IDs are 12-character codes instead of numbers. They are hidden like all IDs, so this only shows if you look at the raw text.

Firefox for Android is not supported: it has no bookmarks or tab groups.

</details>

<details>
<summary>Why can't I record macros with <code>q</code>?</summary>

<kbd>q</kbd> closes the editor, as it closes the buffer in oil.nvim, so macro recording is not available.

</details>

## Privacy and permissions

Tabspoon makes no network requests and collects no data. Tabs, bookmarks and settings stay in your browser. The full policy is in [PRIVACY.md](PRIVACY.md), also published at https://alvarotroya.github.io/tabspoon/privacy.html for the store listings.

| Permission | Used for |
|---|---|
| `tabs` | Reading the titles, URLs and order of the tabs in the window you edit |
| `tabGroups` | Reading the names, colours and collapsed state of tab groups in that window |
| `favicon` (Chrome only) | Showing tab icons from the browser's own icon cache. Firefox has no such permission; there Tabspoon shows the icon Firefox already holds for each open tab |
| `storage` | Settings, and a copy of deleted bookmarks for `:undowrite` |
| `bookmarks` (optional) | The bookmark buffer. Asked for the first time you run `:e bookmarks`; the tab editor works without it |

There are no host permissions and no content scripts, so Tabspoon cannot read or change web pages.

## Contributing

Bug reports, ideas and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup, tests and how to send a change. Issues labelled [good first issue](https://github.com/alvarotroya/tabspoon/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) are small and self-contained.

You need Node.js (see [.nvmrc](.nvmrc)) and pnpm:

```bash
corepack enable
pnpm install
pnpm dev           # Chrome with the extension loaded and live reload
pnpm dev:firefox   # the same in Firefox
pnpm test          # unit tests
pnpm test:e2e      # end-to-end tests in Chromium and Firefox (first: pnpm exec playwright install chromium)
```

<details>
<summary>All commands</summary>

| Command | What it does |
|---|---|
| `pnpm dev` | Run Chrome with the extension and live reload |
| `pnpm dev:firefox` | The same in Firefox |
| `pnpm build` | Production build in `.output/chrome-mv3` |
| `pnpm build:firefox` | Production build in `.output/firefox-mv3` |
| `pnpm typecheck` | TypeScript check |
| `pnpm lint` | Biome lint, failing on warnings |
| `pnpm lint:firefox` | Build for Firefox and run `web-ext lint` on it, failing on warnings |
| `pnpm test` | Unit tests: buffer model, rewrites, dialogs, and editor behaviour with real Vim keys (in jsdom) |
| `pnpm test:coverage` | Unit tests with coverage in `coverage/`; fails below 95% for `src/core` |
| `pnpm test:e2e` | Build the test variants, then run end-to-end tests in Chromium, and the shared specs in Firefox, with the extension loaded; `HEADED=1` shows the window. `test:e2e:chromium` and `test:e2e:firefox` run one browser |
| `pnpm test:screens` | Save screenshots of the themes, the popup and the confirmation dialog in `test-results/screens/` |
| `pnpm zip` | Build the zip for the Chrome Web Store |
| `pnpm zip:firefox` | Build the zip for Firefox Add-ons, and the sources zip its reviewers rebuild it from |
| `pnpm media` | Write the store screenshots, `docs/media/demo.gif` and the social preview (needs ffmpeg; not run in CI) |
| `pnpm icons` | Render `public/icon/*.png` from `tools/icon.svg` and `tools/icon-16.svg`, and the store's promo tile `store/promo-440x280.png` from `tools/promo.html` (not run in CI) |

</details>

**Architecture.** The code has four layers, each importing only from the ones before it. `src/core/` is pure TypeScript that renders tabs and bookmarks as text, parses the edited buffer and plans the browser actions; a lint rule keeps browser APIs out of it, so it is unit tested without a browser. `src/browser/` reads tabs, groups and bookmarks through `chrome.*` and carries out a plan; what differs between Chrome and Firefox is there too, in `platform.ts`. `src/editor/` is the editor page on CodeMirror 6 and `@replit/codemirror-vim`, with a small patch to the Vim library in `patches/`. `entrypoints/` holds the background script, the settings page and the editor page's HTML. The full design is in [docs/design.md](docs/design.md).

Releases are made with release-please from Conventional Commits; see [CONTRIBUTING.md](CONTRIBUTING.md#releases).

## Acknowledgements

- [oil.nvim](https://github.com/stevearc/oil.nvim) by Steven Arcangeli, for the idea of editing a listing as a buffer and writing it to apply the changes. The name is a nod to it: a tablespoon of oil. Tabspoon is not affiliated with or endorsed by oil.nvim or its authors.
- [CodeMirror 6](https://codemirror.net/), the editor.
- [@replit/codemirror-vim](https://github.com/replit/codemirror-vim), the Vim mode.
- [WXT](https://wxt.dev/), the extension framework.

## License

[MIT](LICENSE)
