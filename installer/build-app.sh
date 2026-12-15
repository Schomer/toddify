#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DIST_DIR="$ROOT_DIR/dist"
APP_DIR="$DIST_DIR/Toddify.app"
CONTENTS="$APP_DIR/Contents"
MACOS_DIR="$CONTENTS/MacOS"
RESOURCES_DIR="$CONTENTS/Resources"
SRC_BUNDLE="$RESOURCES_DIR/toddify-src"

VERSION="$(python3 -c "import json; print(json.load(open('$ROOT_DIR/package.json'))['version'])")"
echo "Building Toddify.app v$VERSION..."

rm -rf "$APP_DIR"
mkdir -p "$MACOS_DIR" "$SRC_BUNDLE/src"

# Compile universal binary (arm64 + x86_64) when possible, else native arch
TMP_ARM64="$(mktemp -t toddify-arm64)"
TMP_X86="$(mktemp -t toddify-x86)"
trap 'rm -f "$TMP_ARM64" "$TMP_X86"' EXIT

swiftc -O -parse-as-library \
  -target arm64-apple-macos13.0 \
  -framework SwiftUI -framework AppKit \
  "$ROOT_DIR/installer/ToddifyApp.swift" \
  -o "$TMP_ARM64"

if swiftc -O -parse-as-library \
  -target x86_64-apple-macos13.0 \
  -framework SwiftUI -framework AppKit \
  "$ROOT_DIR/installer/ToddifyApp.swift" \
  -o "$TMP_X86" 2>/dev/null; then
  lipo -create "$TMP_ARM64" "$TMP_X86" -output "$MACOS_DIR/Toddify"
  echo "Built universal binary (arm64 + x86_64)."
else
  cp "$TMP_ARM64" "$MACOS_DIR/Toddify"
  echo "Built arm64 binary."
fi
chmod +x "$MACOS_DIR/Toddify"

# Copy Info.plist with version stamped and app icon
sed "s/__VERSION__/$VERSION/g" "$ROOT_DIR/installer/Info.plist" > "$CONTENTS/Info.plist"
if [ -f "$ROOT_DIR/assets/toddify-icon.icns" ]; then
  cp "$ROOT_DIR/assets/toddify-icon.icns" "$RESOURCES_DIR/AppIcon.icns"
fi

# Bundle fallback Toddify source files
cp "$ROOT_DIR/package.json" "$SRC_BUNDLE/package.json"
cp "$ROOT_DIR/src/icons.js" \
   "$ROOT_DIR/src/color.js" \
   "$ROOT_DIR/src/spotify.js" \
   "$ROOT_DIR/src/views.js" \
   "$ROOT_DIR/src/main.js" \
   "$ROOT_DIR/src/early-hook.js" \
   "$ROOT_DIR/src/styles.css" \
   "$SRC_BUNDLE/src/"

# Sign with Developer ID if provided (swiftc already ad-hoc signs arm64 binaries)
if [ -n "${DEVELOPER_ID:-}" ]; then
  codesign --force --deep --options runtime --timestamp --sign "$DEVELOPER_ID" "$APP_DIR"
  echo "Signed with: $DEVELOPER_ID"
else
  echo "Skipping Developer ID signing (set DEVELOPER_ID=\"Developer ID Application: ...\" to sign for distribution)."
fi

# Package zip for sharing (versioned + stable Toddify.zip)
ZIP_PATH="$DIST_DIR/Toddify-$VERSION.zip"
STABLE_ZIP_PATH="$DIST_DIR/Toddify.zip"
rm -f "$ZIP_PATH" "$STABLE_ZIP_PATH"
ditto -c -k --keepParent "$APP_DIR" "$ZIP_PATH"
cp "$ZIP_PATH" "$STABLE_ZIP_PATH"
echo "Created: $APP_DIR"
echo "Created: $ZIP_PATH"
echo "Created: $STABLE_ZIP_PATH"
