#!/usr/bin/env bash
# Downloads the offline speech model into models/ (run once, then commit the file).
#
#   bash scripts/get-model.sh
#
# Needs: curl or wget, tar, gzip (and unzip only for the backup source).
# Override the source with MODEL_URL=... (a .tar.gz) or MODEL_ZIP_URL=... (an official Vosk .zip).
set -euo pipefail

NAME="vosk-model-small-en-us-0.15"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="$HERE/models/$NAME.tar.gz"
TAR_URL="${MODEL_URL:-https://ccoreilly.github.io/vosk-browser/models/$NAME.tar.gz}"
ZIP_URL="${MODEL_ZIP_URL:-https://alphacephei.com/vosk/models/$NAME.zip}"
MIN_BYTES=$((5 * 1024 * 1024))

mkdir -p "$HERE/models"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

fetch() {  # fetch URL FILE
  if command -v curl >/dev/null 2>&1; then curl -fL --retry 3 --progress-bar -o "$2" "$1"
  elif command -v wget >/dev/null 2>&1; then wget -O "$2" "$1"
  else echo "Install curl or wget first." >&2; return 2; fi
}

# A usable model archive is a gzip tar that contains am/final.mdl and conf/model.conf.
valid() {
  local f="$1" size
  [ -s "$f" ] || return 1
  size=$(wc -c < "$f")
  [ "$size" -ge "$MIN_BYTES" ] || { echo "  file is only $size bytes"; return 1; }
  tar tzf "$f" > "$WORK/list.txt" 2>/dev/null || { echo "  not a valid .tar.gz"; return 1; }
  grep -q 'am/final.mdl' "$WORK/list.txt" || { echo "  no am/final.mdl inside"; return 1; }
  grep -q 'conf/model.conf' "$WORK/list.txt" || { echo "  no conf/model.conf inside"; return 1; }
}

echo "1/2  Trying the ready-made archive:"
echo "     $TAR_URL"
if fetch "$TAR_URL" "$WORK/model.tar.gz" && valid "$WORK/model.tar.gz"; then
  mv "$WORK/model.tar.gz" "$OUT"
else
  echo
  echo "2/2  That did not work. Building the archive from the official Vosk model instead:"
  echo "     $ZIP_URL"
  command -v unzip >/dev/null 2>&1 || { echo "unzip is needed for this backup route (sudo apt install unzip), or download the .tar.gz in a browser and save it as models/$NAME.tar.gz." >&2; exit 1; }
  fetch "$ZIP_URL" "$WORK/model.zip"
  unzip -q "$WORK/model.zip" -d "$WORK/unz"
  dir="$(find "$WORK/unz" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
  [ -n "$dir" ] || { echo "The zip had no model folder inside." >&2; exit 1; }
  tar czf "$WORK/model.tar.gz" -C "$(dirname "$dir")" "$(basename "$dir")"
  valid "$WORK/model.tar.gz" || { echo "The downloaded model does not look right." >&2; exit 1; }
  mv "$WORK/model.tar.gz" "$OUT"
fi

echo
echo "Done: $OUT ($(du -h "$OUT" | cut -f1))"
echo "Next: git add models/$NAME.tar.gz && git commit -m 'Add offline speech model' && git push"
