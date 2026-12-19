# Project agent notes

What a person or coding agent needs to pick up this repository on a new
machine. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup, checks, tests, media,
icons, the Vim patch and releases; [docs/design.md](docs/design.md) covers the
buffer format, what `:w` does and the architecture. Read both first. This file
adds the invariants, the repository settings that live outside the code, and
how the project is run.

## What this is

An MV3 extension for Chrome and Firefox desktop that shows the tabs of a window
(and, behind `:e bookmarks`, the bookmark tree) as text in a CodeMirror 6
editor with Vim keys. Editing the text and writing with `:w` closes, opens,
moves, regroups and renames the real tabs. Built with WXT, strict TypeScript,
pnpm, Vitest, Playwright and WebdriverIO, Biome.

## Invariants a change must keep

- Layers: `core → browser → editor → entrypoints`. `src/core` is pure
  TypeScript; Biome enforces it and rejects import cycles. What differs between
  Chrome and Firefox is decided in `src/browser/platform.ts`, not above it.
- Each buffer line carries a hidden tab or bookmark id. The user can never
  edit or see it; planning matches lines to real tabs only through it.
- Planning is pure: `(rendered state, edited buffer) → actions or errors`
  (`src/core/plan.ts`, `src/core/bookmarks/plan.ts`). Nothing touches the
  browser until the user confirms. Apply order is fixed (design.md, "Applying a
  plan").
- Every editor state swap (buffer switch, reload) goes through `swapState` in
  `src/editor/vim.ts`.
- `@replit/codemirror-vim-core` is patched (`patches/`). The editor uses the
  patch hooks and some private CodeMirror fields (`view.updateState` in
  `undoGroups.ts`, `cm.marks` in `vim.ts`), so updates of CodeMirror or the Vim
  packages need a full test run and a manual check, not a blind merge.
- Permissions are `tabs`, `tabGroups`, `favicon` (Chrome only), `storage`, and
  optional `bookmarks`. Do not add a permission, host permission or content
  script without the owner's agreement: it changes the install warning and the
  store review. The extension pages' CSP in `wxt.config.ts` allows only the
  extension's own files and `data:`; keep it, it backs the privacy policy.
- The Firefox add-on id `tabspoon@alvarotroya.github.io` must never change
  once the add-on is on AMO.
- A behaviour change comes with a test: core logic in `tests/unit/` (a golden
  line in `tests/unit/golden/` for planning cases), anything touching real tabs
  or bookmarks in `tests/e2e/`. Shared specs (`*.shared.spec.ts`) run in both
  browsers through `tests/e2e/driver.ts`.

## How the project is run

- Every change goes through a pull request. Pull requests are squash-merged,
  and the PR title becomes the commit on `main`, so it must be a Conventional
  Commit (`type(scope): summary`). release-please builds the version and the
  changelog from those titles.
- A pull request may be merged once CI is green; no review approval is
  required. The owner merges their own and agents' PRs this way.
- Commits must be made with the owner's personal identity
  (`alvaro.troya.ec@googlemail.com`) and signed, never with a work email.
  Commits, PR text and issues carry no AI attribution.
- Outside contributors: GitHub holds the first CI run of a new contributor
  until a maintainer approves it (Actions tab, or
  `gh api -X POST repos/alvarotroya/tabspoon/actions/runs/<id>/approve`).
  Review, run the suite locally, then approve the run. Maintainers may push to
  a contributor's branch to resolve small conflicts; say so in a comment.
- Dependabot opens weekly grouped updates with a 7-day cooldown.
  `dependabot-automerge.yml` auto-merges only minor and patch updates of
  development dependencies on green CI. Shipped dependencies (CodeMirror, the
  Vim plugin), GitHub Actions and majors stay open for review, because of the
  private-field use above.

## Releasing

See CONTRIBUTING.md, "Releases", for the mechanics. Two things are not
obvious:

- The repository has no `RELEASE_PLEASE_TOKEN` secret, so the release PR is
  opened with `GITHUB_TOKEN` and does not start CI. Close and reopen it (or set
  that secret to a fine-grained token or GitHub App token with contents and
  pull-request write access), wait for green, then squash-merge it.
- A docs-only or chore-only change does not open a release PR. It ships with
  the next `feat` or `fix`.

After the release workflow finishes, check that the release has the Chrome,
Firefox and sources zips and `SHA256SUMS`, that the checksums match, and that
both manifests show the new version and unchanged permissions.

## Store submission

Nothing is published yet. Listing text, permission justifications, privacy-tab
answers, reviewer notes and the upload checklist are in
[store/README.md](store/README.md); screenshots and the promo tile are in
`store/`. The privacy policy is served from GitHub Pages
(`https://alvarotroya.github.io/tabspoon/privacy.html`). Uploads are done by
hand from the release zips; publishing from CI is not set up.

## Repository settings (not in the code)

These live in the GitHub settings and survive a clone only by being written
down here:

- Merging: squash only (merge commits and rebase off), squash title from the PR
  title, empty body, auto-merge allowed, head branches deleted after merge.
- Ruleset "Protect main" on the default branch: no deletion, no force-push,
  changes through a pull request with all review threads resolved (0 approvals
  required), and required checks `typecheck`, `lint`, `unit`, `build`, `e2e`.
  Repository admins may bypass it through a pull request only.
- Actions: default workflow token is read-only; workflows may approve PRs
  (used by Dependabot auto-merge).
- Security: Dependabot alerts and security updates, secret scanning with push
  protection, private vulnerability reporting, CodeQL default setup, OpenSSF
  Scorecard (`scorecard.yml`).
- Pages: built from `main` by `pages.yml` (environment `github-pages`).
- Social preview: `docs/media/social-preview.png`, uploaded by hand under
  Settings → General (no API).

## Where things stand

- Latest release and changes: [CHANGELOG.md](CHANGELOG.md).
- Open work is in the issues; each one names the files and a proposed fix.
  The most useful first: #49 (unit tests for `applyPlan`), #51 (Dependabot
  policy), #52 (E2E retries and CI split, the known flaky Firefox start-up),
  #42 (a background title change closes the `:` prompt). #13 tracks
  upstreaming the Vim patch.
- Known CI noise: the first Firefox E2E test occasionally times out on browser
  start-up. Re-run the job before investigating.

## Maintaining this file

Keep it to knowledge most sessions need. Point to files instead of repeating
them, and update the settings list when a GitHub setting changes.
