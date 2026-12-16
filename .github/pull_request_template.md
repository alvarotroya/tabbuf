## What and why

<!-- What does this change, and why? Link the issue: "Closes #123". -->

## How it was tested

<!-- New or changed tests, and anything you checked by hand. -->

## Checklist

- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` and `pnpm test:e2e` pass
- [ ] Tests cover the change (a bug fix has a test that fails without it)
- [ ] `src/core/` still does not call `chrome.*` (`pnpm lint` checks this)
- [ ] README, `docs/design.md` and the in-app help are updated if behaviour changed
- [ ] The PR title follows Conventional Commits; it becomes the squashed commit and the release notes in CHANGELOG.md
