#!/usr/bin/env bash
# Rebuild the Firefox add-on from the sources zip, as an AMO reviewer would, and check that
# every file matches the add-on zip. Run after `pnpm zip:firefox`.
set -euo pipefail

out="$(cd "$(dirname "$0")/.." && pwd)/.output"
sources=$(ls "$out"/*-sources.zip)
addon=$(ls "$out"/*-firefox.zip)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

unzip -q "$sources" -d "$work/src"
unzip -q "$addon" -d "$work/expected"
(cd "$work/src" && pnpm install --frozen-lockfile --silent && pnpm exec wxt build -b firefox >/dev/null)
diff -r "$work/expected" "$work/src/.output/firefox-mv3"
echo "The sources zip rebuilds the add-on exactly."
