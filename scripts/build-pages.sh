#!/usr/bin/env bash
# Builds the GitHub Pages site in .output/pages: docs/site, the icon and demo, and
# PRIVACY.md as privacy.html. Renders the Markdown with GitHub's API, so `gh` must be
# signed in (in CI, GH_TOKEN).
set -euo pipefail

cd "$(dirname "$0")/.."
out=.output/pages
rm -rf "$out"
mkdir -p "$out"
cp docs/site/* "$out/"
cp public/icon/128.png "$out/icon-128.png"
cp docs/media/demo.gif "$out/demo.gif"

body=$(gh api markdown -f mode=markdown -f text="$(cat PRIVACY.md)")
cat > "$out/privacy.html" <<HTML
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tabspoon privacy policy</title>
<link rel="icon" href="icon-128.png">
<link rel="stylesheet" href="style.css">
</head>
<body>
$body
<footer><a href="./">Tabspoon</a></footer>
</body>
</html>
HTML
echo "Built $out"
