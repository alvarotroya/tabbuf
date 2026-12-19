# Store listings

Text and images for the Chrome Web Store (CWS) and Firefox Add-ons (AMO). Not shipped in
the extension. The zips to upload are attached to each [GitHub release](https://github.com/alvarotroya/tabspoon/releases).

## Name

Tabspoon

## Summary

CWS (132 characters max) and AMO (250 max):

Edit your tabs as a text buffer with Vim keys: delete, move, group and open tabs, then :w to apply.

## Description

Tabspoon shows the tabs of your window as lines of text in an editor that uses Vim keys.

- Delete a line to close a tab.
- Move lines to reorder tabs.
- Indent lines under a header to group them; edit the header to rename or recolour the group.
- Type a URL on a new line to open a tab; copy a line to duplicate one.
- Edit a tab's URL to load a new page in it; press gd to show or hide URLs.
- Edit your bookmarks the same way with :e bookmarks: rename, move between folders, delete and sort them, and copy lines between tabs and bookmarks.

Sort tabs with :sort, group them by site with :groupby domain, spot and remove duplicates with :dedup, and strip tracking parameters with :cleanurls.

It is a Vim editor: press i to type and Esc to stop; help opens on first use and with g?. Nothing changes until you write the buffer with :w. A dialog lists every change first. 19 themes, including Tokyo Night, Catppuccin, Kanagawa, Rosé Pine and Gruvbox, plus your own CSS.

Open it with Alt+Shift+O, the toolbar icon, or a bookmark to its page. It works on every page, including the browser's own pages and the new-tab page, and does not interfere with Vimium.

No data is collected or sent anywhere. Source code: https://github.com/alvarotroya/tabspoon

## Images

| Asset | File |
|---|---|
| Icon, 128 × 128 | `public/icon/128.png`, from `scripts/icon.svg` by `pnpm icons` |
| Screenshots, 1280 × 800 | `screenshots/`, written by `pnpm media` from the test build |
| Small promo tile, 440 × 280 (CWS) | `promo-440x280.png`, from `scripts/promo.html` by `pnpm icons` |

Screenshot captions, in upload order (the first one is the listing's lead image):

| File | Caption |
|---|---|
| `1-grouping.png` | Edit the text, then :w lists every change before it is applied |
| `2-tab-buffer.png` | Your tabs as lines of text, with Vim keys, groups and duplicate marks |
| `3-bookmark-buffer.png` | Edit bookmarks the same way with :e bookmarks |
| `4-theme-titles-only.png` | 19 themes, or your own CSS; gd hides the URLs |
| `5-help.png` | Help opens on first use and with g? |

## Links

| | |
|---|---|
| Homepage | https://alvarotroya.github.io/tabspoon/ |
| Support | https://github.com/alvarotroya/tabspoon/issues |
| Privacy policy | https://alvarotroya.github.io/tabspoon/privacy.html (from [PRIVACY.md](../PRIVACY.md)) |
| Licence | MIT |

## Permissions

| Permission | Justification |
|---|---|
| `tabs` | Read tab titles and addresses to show them in the editor; close, move, open and duplicate tabs, and load an address the user typed into a tab, when the user confirms. |
| `tabGroups` | Show, create, rename, recolour and collapse tab groups. |
| `favicon` (Chrome only) | Show each tab's icon next to its title, from the browser's icon cache. |
| `storage` | Save the user's settings (tab or popup, theme, custom CSS) and remember the popup window so the shortcut focuses it instead of opening a second one. Keep a copy of bookmarks the user deleted, so they can be restored. |
| `bookmarks` (optional) | Show the user's bookmarks and folders in the editor; create, rename, move and delete them, and change their addresses, when the user confirms. Requested only when the user opens the bookmark editor. |

No host permissions, no content scripts, no remote code.

## Chrome Web Store

Upload `tabspoon-<version>-chrome.zip`.

- Category: Productivity, Workflow & Planning.
- Language: English.

Privacy practices tab:

- Single purpose: Managing the tabs, tab groups and bookmarks of the browser with a keyboard-driven text editor.
- Permission justifications: the table above, one field per permission. There is no host permission to justify.
- Remote code: "No, I am not using remote code."
- Data usage: tick none of the data types. Tabspoon reads tab titles, addresses and bookmarks only to show and change them on the user's device; nothing is collected, stored off the device or sent.
- Certify all three statements: no selling or transferring data to third parties outside the approved use cases, no use or transfer unrelated to the single purpose, and no use or transfer to determine creditworthiness or for lending.
- Privacy policy URL: https://alvarotroya.github.io/tabspoon/privacy.html

## Firefox Add-ons

Upload `tabspoon-<version>-firefox.zip`, and `tabspoon-<version>-sources.zip` when AMO asks for source code (the build bundles and minifies).

- Add-on ID: `tabspoon@alvarotroya.github.io`. Firefox 142 or later.
- Compatibility: Firefox for desktop only. Untick Firefox for Android: it has no bookmarks or tab groups API.
- Categories: Tabs, Bookmarks. Tags: vim, tabs, bookmarks, keyboard, productivity.
- Data collection: none, declared in the manifest (`data_collection_permissions: ["none"]`).
- Licence: MIT. Privacy policy: the text of PRIVACY.md, or the URL above.

Notes to reviewer:

> Tabspoon is built with WXT (Vite) from TypeScript and bundles CodeMirror 6 and @replit/codemirror-vim. The uploaded sources zip contains everything needed: BUILDING.md has the steps (Node.js 24, pnpm 12.10.1, then `pnpm install --frozen-lockfile && pnpm zip:firefox`); the output is .output/firefox-mv3. One dependency is patched by pnpm from patches/ at install. CI rebuilds the add-on from the sources zip and compares it file by file (scripts/check-sources.sh).
>
> To try it: press Alt+Shift+O, or click the toolbar button, to open the editor for the current window. Delete a line with dd and type :w, then y, to close that tab. :e bookmarks asks for the optional bookmarks permission and opens the bookmark editor. g? shows the help.
>
> No remote code, no network requests, no data collection.

## Before each submission

1. Merge the release PR and check that the release has the Chrome, Firefox and sources zips and `SHA256SUMS`.
2. Run `pnpm media` if the UI changed, and upload the new screenshots.
3. Check this file against the current features and permissions.
