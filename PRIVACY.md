# Privacy policy

Tabspoon does not collect any data, and no data leaves your device. This policy covers Tabspoon for Chrome and for Firefox.

## What it reads and why

| Permission | Used for |
|---|---|
| `tabs` | Reading the titles, addresses and order of the tabs in the window you open the editor for, only to show them in the editor. |
| `tabGroups` | Reading the names, colours and collapsed state of tab groups in that window, to show them as group headers. |
| `favicon` (Chrome only) | Showing each tab's icon from the browser's own icon cache. This does not fetch anything from the web. In Firefox, Tabspoon shows the icon Firefox already holds for each open tab, and nothing else. |
| `storage` | Keeping your settings and, for the bookmark editor, a copy of deleted bookmarks (see below). |
| `bookmarks` (optional) | Reading and changing your bookmarks in the bookmark editor. Asked for only the first time you open it (`:e bookmarks`); you can refuse, and the tab editor still works. |

Tabspoon has no host permissions and no content scripts, so it cannot read or change the content of web pages.

## What it changes

- It changes tabs, tab groups and bookmarks only when you write the buffer (`:w`) and, unless you turned the confirmation off for simple writes, confirm the list of changes.
- Opening a URL you typed into the buffer loads that page in a tab, as typing it in the address bar would.

## What it stores

- In the browser's local extension storage: your settings (tab or popup, theme, custom CSS, line spacing, which view to use, whether to confirm simple writes, whether the first-run help was shown).
- In the same storage, before it deletes bookmarks: a copy of them, so `:undowrite` can restore them. The last 20 writes are kept.
- In session storage, which the browser clears when it closes: the ID of the popup window.
- `:export` saves a bookmarks HTML file through the browser's normal download, only when you run it.

Nothing is synced to an account or sent anywhere. Removing the extension removes its storage.

In Firefox, the add-on declares that it collects no data (`data_collection_permissions: none`).

## Network

Tabspoon makes no network requests. It contains no analytics, tracking or advertising code, and none of the libraries it includes make network requests.

## Contact

Questions about this policy: open an issue at https://github.com/alvarotroya/tabspoon/issues.
