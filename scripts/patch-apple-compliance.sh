#!/bin/sh
# Re-apply App Store compliance keys that safari-web-extension-converter
# does not know about. Run after every `converter --force` regeneration,
# because --force rewrites the four Info.plist stubs from scratch.
#
# Idempotent: safe to run multiple times.
set -eu

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)/app/探月 IXL 专注模式"

for plist in "iOS (App)/Info.plist" "macOS (App)/Info.plist"; do
  full="$APP_DIR/$plist"
  if [ ! -f "$full" ]; then
    echo "missing: $full" >&2
    exit 1
  fi
  # ITSAppUsesNonExemptEncryption=false:
  # app only uses system-provided HTTPS/TLS, which is export-compliance exempt.
  # Suppresses the "Does your app use encryption?" prompt on every TestFlight upload.
  /usr/libexec/PlistBuddy -c "Delete :ITSAppUsesNonExemptEncryption" "$full" 2>/dev/null || true
  /usr/libexec/PlistBuddy -c "Add :ITSAppUsesNonExemptEncryption bool false" "$full"
  echo "patched: $plist"
done

echo "Apple compliance keys applied."
