#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$ROOT_DIR/dist"
DOTNET_BIN="${DOTNET_BIN:-$HOME/.dotnet/dotnet}"

mkdir -p "$OUT_DIR"

publish_rid() {
  local RID="$1"
  local ARCHIVE="$2"
  echo "==> Publishing Desktop.App ($RID)..."
  "$DOTNET_BIN" publish "$ROOT_DIR/src/Desktop.App/Desktop.App.csproj" \
    -c Release -r "$RID" --self-contained true \
    -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true \
    -o "$OUT_DIR/raw-$RID"

  if [[ "$ARCHIVE" == *.zip ]]; then
    (cd "$OUT_DIR/raw-$RID" && zip -qr "$OUT_DIR/$ARCHIVE" .)
  else
    tar -czf "$OUT_DIR/$ARCHIVE" -C "$OUT_DIR/raw-$RID" .
  fi
}

publish_rid "win-x64" "ITPlatform-Desktop-win-x64.zip"
publish_rid "osx-arm64" "ITPlatform-Desktop-osx-arm64.zip"
publish_rid "osx-x64" "ITPlatform-Desktop-osx-x64.zip"
publish_rid "linux-x64" "ITPlatform-Desktop-linux-x64.tar.gz"

echo "Hazır paketler: $OUT_DIR"
ls -lh "$OUT_DIR"/ITPlatform-Desktop-*
