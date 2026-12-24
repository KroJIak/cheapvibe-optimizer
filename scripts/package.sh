#!/usr/bin/env bash
# Build a clean, load-unpacked-ready release archive in dist/.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

VERSION="$(node -p "require('./manifest.json').version")"
OUT_DIR="$ROOT/dist"
ZIP_PATH="$OUT_DIR/cheapvibe-optimizer-v${VERSION}.zip"

mkdir -p "$OUT_DIR"
rm -f "$ZIP_PATH"

# Keep the archive minimal: Chrome only needs the manifest, extension sources
# and runtime icons. Docs, tests and repository metadata stay on GitHub.
zip -q -r "$ZIP_PATH" \
  manifest.json \
  _locales \
  src \
  assets/icons \
  LICENSE \
  -x '*.DS_Store' '*.map'

echo "Built $ZIP_PATH"
unzip -l "$ZIP_PATH" | tail -n +2

XPI_PATH="${ZIP_PATH%.zip}.xpi"
cp "$ZIP_PATH" "$XPI_PATH"
echo "Built $XPI_PATH"
