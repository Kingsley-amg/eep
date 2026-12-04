#!/bin/sh
# Builds the published site into $1 (default: dist/): same files as site/, with JavaScript and CSS minified.
set -e
cd "$(dirname "$0")"
OUT="${1:-dist}"
ESB="${ESBUILD:-npx --yes esbuild@0.24}"
mkdir -p "$OUT"
(cd site && tar --exclude=README.md -cf - .) | (cd "$OUT" && tar -xf -)
for f in app.js exam.js parser.js guard.js; do $ESB "site/$f" --minify --target=es2019 --legal-comments=none --log-level=warning > "$OUT/$f"; done
$ESB site/styles.css --minify --log-level=warning > "$OUT/styles.css"
echo "Built $OUT"
