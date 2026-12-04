#!/bin/sh
# Builds the published site into $1 (default: dist/): same files as site/, with JavaScript and CSS minified.
set -e
cd "$(dirname "$0")"
OUT="${1:-dist}"
SRC="${SRC:-site}"   # folder with the readable files
ESB="${ESBUILD:-npx --yes esbuild@0.24}"
mkdir -p "$OUT"
(cd "$SRC" && tar --exclude=build.sh --exclude=README.md -cf - .) | (cd "$OUT" && tar -xf -)
for f in app.js exam.js parser.js guard.js; do $ESB "$SRC/$f" --minify --target=es2019 --legal-comments=none --log-level=warning > "$OUT/$f"; done
$ESB "$SRC/styles.css" --minify --log-level=warning > "$OUT/styles.css"
echo "Built $OUT"
