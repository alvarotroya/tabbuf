# Chrome Web Store listing (draft)

## Name

tabbuf (working name; check for conflicts before submitting)

## Summary (max 132 characters)

Edit your tabs as a text buffer with Vim keys: delete, move, group and open tabs, then :w to apply.

## Description

tabbuf shows the tabs of your window as lines of text in a Vim editor.

- Delete a line to close a tab.
- Move lines to reorder tabs.
- Indent lines under a header to group them; edit the header to rename or recolour the group.
- Type a URL on a new line to open a tab; copy a line to duplicate one.
- Edit a tab's URL to load a new page in it; press gd to show or hide URLs.
- Edit your bookmarks the same way with :e bookmarks: rename, move between folders, delete and sort them, and copy lines between tabs and bookmarks.

Sort tabs with :sort, group them by site with :groupby domain, spot and remove duplicates with :dedup, and strip tracking parameters with :cleanurls.

It is a Vim editor: press i to type and Esc to stop; help opens on first use and with g?. Nothing changes until you write the buffer with :w. A dialog lists every change first. 19 themes, including Tokyo Night, Catppuccin, Kanagawa, Rosé Pine and Gruvbox, plus your own CSS.

Open it with Alt+Shift+O, the toolbar icon, or a bookmark to its page. It works on every page, including chrome:// pages and the new-tab page, and does not interfere with Vimium.

No data is collected or sent anywhere.

## Category

Workflow & Planning (or Tools)

## Permission justifications

| Permission | Why |
|---|---|
| `tabs` | Read tab titles and addresses to show them in the editor; close, move, open and duplicate tabs, and load an address the user typed into a tab, when the user confirms. |
| `tabGroups` | Show, create, rename, recolour and collapse tab groups. |
| `favicon` | Show each tab's icon next to its title. |
| `storage` | Save the user's settings (tab or popup, theme, custom CSS) and remember the popup window so the shortcut focuses it instead of opening a second one. Keep a copy of bookmarks the user deleted, so they can be restored. |
| `bookmarks` (optional) | Show the user's bookmarks and folders in the editor; create, rename, move and delete them, and change their addresses, when the user confirms. Requested only when the user opens the bookmark editor. |

No host permissions, no content scripts, no remote code.

## Single purpose

Managing the tabs, tab groups and bookmarks of the browser with a keyboard-driven text editor.

## Assets still needed

- 128×128 icon: `public/icon/128.png` (done)
- At least one 1280×800 screenshot (the end-to-end tests write candidates to `test-results/screens/tab-*.png`)
- Optional 440×280 promotional tile
- Privacy policy URL: host `PRIVACY.md` somewhere public
