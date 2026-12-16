# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- MIT license, contributing guide, code of conduct, security policy and issue and pull request templates.
- Biome lint (`pnpm lint`) and GitHub Actions CI: typecheck, lint, unit tests, build and zip, and Playwright end-to-end tests in Chromium.

### Changed

- Renamed from tabbuf to Tabspoon: extension name, package name, zip file names and documentation. Stored settings keep their keys, so existing settings carry over.
- `pnpm test:e2e` builds once, into `.output-e2e/`, and no longer rebuilds `.output/` afterwards.

## [0.1.0]

First version, not yet published to a store.

### Added

- Tab buffer: close, move, group, ungroup, rename and recolour groups, open and duplicate tabs by editing text with Vim keys; `:w` lists the changes and applies them after confirmation.
- Views with titles, URLs or both (`gd`, `gD`).
- Buffer commands: `:sort`, `:groupby domain`, `:dedup`, `:cleanurls`, `:m`, `:t`, `:g` and `:v`, with command-line completion.
- Bookmark buffer (`:e bookmarks`) with folders, folding, `:undowrite` and `:export`.
- Tab or popup mode, 18 themes plus system light/dark, and custom CSS.

[Unreleased]: https://github.com/alvarotroya/tabspoon/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/alvarotroya/tabspoon/releases/tag/v0.1.0
