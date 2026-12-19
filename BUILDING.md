# Building Tabspoon from source

For reviewers of the Firefox add-on, and anyone who wants to check that a release matches
its sources.

You need Node.js 24 (any version allowed by `engines` in `package.json` works) and pnpm
12.10.1, the version in `packageManager`. With Corepack, `corepack enable` picks it.

```bash
pnpm install --frozen-lockfile
pnpm zip:firefox
```

The add-on is `.output/tabspoon-<version>-firefox.zip`; the unpacked build is in
`.output/firefox-mv3/`. `pnpm zip` builds the Chrome version the same way.

The build runs WXT (Vite) over TypeScript in `src/` and `entrypoints/`. It bundles and
minifies the code and the dependencies from `node_modules`; nothing is downloaded or
generated beyond that. One dependency, `@replit/codemirror-vim-core`, is patched by pnpm
from `patches/` during install.

`tools/check-sources-zip.sh` does what a reviewer does: it unpacks the sources zip in an empty
folder, builds it, and compares the result with the add-on zip file by file. CI runs it.
