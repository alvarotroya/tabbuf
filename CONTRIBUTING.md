# Contributing to Tabspoon

Thanks for helping. This guide covers setup, how the code is organised, tests, and how to send a change.

By taking part you agree to follow the [code of conduct](CODE_OF_CONDUCT.md). Report security problems privately as described in [SECURITY.md](SECURITY.md), not in an issue.

## Before you start

For a bug fix, open a pull request directly or open an issue first if the fix is not obvious. For a new feature or a change in behaviour, open an issue first so we can agree on it before you spend time on code. The goals and non-goals are in [docs/design.md](docs/design.md).

## Setup

You need Node.js (the version in [.nvmrc](.nvmrc), or any version allowed by `engines` in `package.json`) and pnpm. With Corepack, the pnpm version in `packageManager` is used automatically:

```bash
corepack enable
pnpm install
```

`pnpm install` also runs `wxt prepare`, which writes the generated types in `.wxt/`. If the type check complains about `defineBackground` or `import.meta.env`, run `pnpm exec wxt prepare`.

Then:

```bash
pnpm dev             # Chrome with the extension loaded and live reload
pnpm dev:firefox     # the same in Firefox
pnpm build           # production build in .output/chrome-mv3
pnpm build:firefox   # production build in .output/firefox-mv3
```

To load a build by hand, open `chrome://extensions`, turn on Developer mode, choose **Load unpacked** and select `.output/chrome-mv3`. In Firefox, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select `.output/firefox-mv3/manifest.json`.

## Checks

Run these before opening a pull request. CI runs all of them.

| Command | What it checks |
|---|---|
| `pnpm typecheck` | TypeScript, in strict mode with `noUncheckedIndexedAccess` |
| `pnpm lint` | Biome lint, failing on warnings. The formatter is off; keep the style of the surrounding code |
| `pnpm lint:firefox` | `web-ext lint` on the Firefox build, failing on warnings |
| `pnpm test` | Unit tests (Vitest, jsdom), including property tests (fast-check) and the golden cases in `tests/unit/golden/` |
| `pnpm test:coverage` | The same with coverage; CI fails it below 95% for `src/core` |
| `pnpm test:e2e` | End-to-end tests (Playwright, in Chromium and Firefox); `test:e2e:chromium` and `test:e2e:firefox` run one browser |
| `pnpm test:screens` | Screenshots of the themes, the popup and the dialog in `test-results/screens/`, for manual checks |

Each line of `tests/unit/golden/*.jsonl` is a window or bookmark tree, an edited buffer, and what planning it gives. Add a case by adding a line without `expected`, then run `UPDATE_GOLDEN=1 pnpm test` and check the diff: it rewrites every `expected` from the current code.

Before the first end-to-end run, install Chromium. Firefox must be installed as usual; WebdriverIO downloads geckodriver for it.

```bash
pnpm exec playwright install chromium
```

Each end-to-end command first builds two test variants of the extension for its browser (`pnpm build:e2e` builds all four), with test hooks such as `openManager` on the background script:

- `.output-e2e/`: `bookmarks` is a required permission, because tests cannot answer a permission prompt. Most tests use this one.
- `.output-e2e-optional/`: the shipping manifest, with `bookmarks` optional. `*.optional.spec.ts` checks the permission flow against it.

Playwright cannot load extensions into Firefox, so Firefox runs only the specs written against the small driver in `tests/e2e/driver.ts` (`*.shared.spec.ts` and `*.optional.spec.ts`). The driver uses Playwright for Chromium and WebdriverIO over WebDriver BiDi for Firefox, so the same spec runs in both. The other specs use Playwright directly and run in Chromium only. Set `HEADED=1` to watch the browser. Chromium runs two tests at a time and Firefox one; on CI a failed test is retried once, and the `e2e` job runs both browsers, with the runner's geckodriver through `GECKODRIVER_PATH`. Tests wait on state (the command line closing, a write finishing, text appearing), not on fixed delays, and a console error or uncaught exception in an extension page fails the test; a test that expects one removes it from the `consoleErrors` fixture. To run one file, test or browser:

```bash
pnpm exec playwright test tests/e2e/bookmarks.spec.ts -g "undowrite"
pnpm exec playwright test --project firefox
```

## How the code is organised

The full architecture is in [docs/design.md](docs/design.md#architecture). In short there are four layers, and each may only import from the ones before it:

```
core → browser → editor → entrypoints
```

| Layer | Folder | May use |
|---|---|---|
| Core | `src/core/` | Plain TypeScript only |
| Browser | `src/browser/` | `chrome.*` APIs and core. What differs between Chrome and Firefox is decided here, mostly in `platform.ts`, never in the layers above |
| Editor | `src/editor/` | CodeMirror, the DOM, browser and core |
| Entrypoints | `entrypoints/` | Page HTML and CSS and startup code. The editor page only calls `startEditor()`; the background script and the settings page are small enough to keep their own logic |

The rule that matters most: **code in `src/core/` must not call `chrome.*` or touch the DOM.** Rendering a window into text, parsing the buffer and computing the plan of actions are pure functions there, so they can be unit tested without a browser. `pnpm lint` fails if a file in `src/core/` imports `src/browser/`, `src/editor/`, `src/settings.ts`, CodeMirror or WXT, or uses the `chrome` global. If core needs data from the browser, define the shape in `src/core/types.ts` (or `src/core/bookmarks/types.ts`), read it in `src/browser/`, and pass it in.

The editor page keeps everything it changes at run time in one `EditorApp` object (`src/editor/state.ts`), created in `start.ts` and passed as the first argument to the functions that need it. Add new page state there rather than in module-level variables.

## Screenshots and the demo GIF

`pnpm media` builds the test variant of the extension, opens it in Chromium with made-up tabs, groups and bookmarks, and writes:

- the store screenshots, 1280×800, to `store/screenshots/`;
- the README demo to `docs/media/demo.gif` (needs `ffmpeg`, for example `brew install ffmpeg`);
- the repository's social preview, 1280×640, to `docs/media/social-preview.png`.

Every https request is answered locally with a page that only has a title, so the script makes no network requests. CI does not run it. Run it again after a visible change to the editor and commit the new files.

## Icons

The PNGs in `public/icon/` are rendered from `tools/icon.svg`, and from `tools/icon-16.svg` for 16 px, by `pnpm icons` (Playwright's Chromium). Edit the SVGs, not the PNGs. The 128 px icon has 96 px of artwork inside 16 px of transparent padding, as the stores expect. The same command renders the 440 × 280 promo tile, `store/promo-440x280.png`, from `tools/promo.html`.

The store listing text, permission justifications and the answers for the Chrome Web Store privacy tab and Firefox Add-ons are in [store/README.md](store/README.md). `tools/build-pages.sh` builds the GitHub Pages site (`docs/site/` and PRIVACY.md as `privacy.html`), which the Pages workflow publishes from `main`.

## Adding a test

- **Core logic** (render, parse, plan, buffer rewrites): add a case to the matching file in `tests/unit/`, for example `core.test.ts`, `transforms.test.ts` or `bookmarks.test.ts`. These tests build a window or bookmark tree as plain objects and check the buffer text or the plan.
- **Editor behaviour** (Vim keys, hidden IDs, decorations): `tests/unit/editor.test.ts` runs the real editor in jsdom, using the modules in `src/editor/`.
- **Anything that changes real tabs or bookmarks**: add a Playwright test in `tests/e2e/`. Use the fixtures in `tests/e2e/fixtures.ts`: `openTab` opens a local test page with a given title, `openManager` opens the editor, `keys` types Vim keys (with `<CR>`, `<Esc>` and similar), and `layout` and `tabs` read the browser's real state.

A bug fix should come with a test that fails without the fix.

## The patch on the Vim library

`@replit/codemirror-vim` depends on `@replit/codemirror-vim-core`, which is patched with pnpm's `patchedDependencies` (see `pnpm-workspace.yaml` and `patches/`). The patch:

- makes linewise operators (`dd`, `yy`, `>>`, `V`), puts (`p`, `]p`) and `o` treat a closed fold as one line, as Vim does, through a `cm.foldedEnd` hook that the editor sets;
- lets the editor choose the indentation of a line opened with `o` or `O`, through `cm.openLineIndent`;
- makes `iW` and `aW` work on a WORD that ends in a symbol, such as most URLs;
- parses `:m0` as `:m` with address `0`, since Vim command names are letters only.

[docs/design.md](docs/design.md#testing) has more detail. pnpm applies the patch on `pnpm install`. If you update `@replit/codemirror-vim`, check whether the patch still applies; if the version of `@replit/codemirror-vim-core` changes, the patch must be moved to the new version:

```bash
pnpm patch @replit/codemirror-vim-core@<version>
# apply the changes in the folder pnpm prints, then:
pnpm patch-commit <folder>
```

Then run both test suites. If a change could go upstream, mention it in the pull request.

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/):

```
<type>(<optional scope>): <summary in the imperative>
```

Common types are `feat`, `fix`, `docs`, `test`, `refactor`, `build`, `ci` and `chore`. Keep each commit to one logical change. A `!` after the type, or a `BREAKING CHANGE:` footer, marks a breaking change.

Pull requests are squash-merged, and the pull request title becomes the commit on `main`. Give the title the same `<type>(<optional scope>): <summary>` form.

The commit messages are the release notes: [CHANGELOG.md](CHANGELOG.md) is generated from them, so do not edit it by hand.

## Releases

[release-please](https://github.com/googleapis/release-please) (`.github/workflows/release.yml`) keeps a release pull request open on `main`. It collects the `feat`, `fix` and breaking commits since the last release, picks the next version from them, bumps `version` in `package.json` (WXT takes the extension's version from there) and adds a section to `CHANGELOG.md`.

Merging the release pull request tags `vX.Y.Z` and creates the GitHub release. The same workflow run then builds the zip, writes `SHA256SUMS`, adds a build provenance attestation for the zip, and uploads the zip and `SHA256SUMS` to the release. To check a downloaded zip:

```bash
sha256sum -c SHA256SUMS
gh attestation verify tabspoon-<version>-chrome.zip --repo alvarotroya/tabspoon
```

To force a version, put `Release-As: X.Y.Z` in the body of a commit on `main`.

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Make the change, with tests, and run the checks above.
3. Open a pull request against `main` and fill in the template. Link the issue it closes.
4. CI must pass. A maintainer reviews the change; reply to comments by pushing new commits rather than force-pushing, so the review history stays readable.
5. The pull request is merged once it is approved and green.
