# Security policy

## Reporting a vulnerability

Please report security problems privately through GitHub: open the [Security tab](https://github.com/alvarotroya/tabspoon/security) of this repository and choose **Report a vulnerability**, or go straight to [the report form](https://github.com/alvarotroya/tabspoon/security/advisories/new). Do not open a public issue.

Include the browser and version, the Tabspoon version or commit, the steps to reproduce, and what an attacker could do with it.

You should get a reply within a week. Once the problem is confirmed, a fix is released and the advisory is published, with credit to you if you want it.

## Supported versions

Only the latest release, and `main`, get security fixes.

## Scope

Tabspoon runs only in the browser. It has no server, makes no network requests and has no host permissions (see [PRIVACY.md](PRIVACY.md)). Reports that matter most are ones where a web page, another extension or a crafted tab title or URL can make Tabspoon run code, change tabs or bookmarks without the user's confirmation, or read data it should not.
