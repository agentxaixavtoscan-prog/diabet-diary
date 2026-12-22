#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
archive="${1:-}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
if [[ -z "$archive" ]]; then
  archive="$tmp/ru-model.zip"
  curl -fL --retry 2 --max-time 300 https://alphacephei.com/vosk/models/vosk-model-small-ru-0.22.zip -o "$archive"
fi
expected=961d5ff98a17f4aa6de69864d0aa71fa5bac682301d2b5d17a3f24c5c99a46d4
printf '%s  %s\n' "$expected" "$archive" | sha256sum --check
unzip -q "$archive" -d "$tmp"
echo "$expected" > "$tmp/vosk-model-small-ru-0.22/uuid"
target=app/src/main/assets/vosk-ru
mkdir -p "$target"
cp -a "$tmp/vosk-model-small-ru-0.22/." "$target/"
