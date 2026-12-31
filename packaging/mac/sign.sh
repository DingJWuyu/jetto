#!/bin/bash
# The developer build has no speech program. Downloads have all three programs before signing starts.
set -euo pipefail
[[ $# == 1 && $(uname -s) == Darwin && -d $1 && ! -L $1 && $(basename "$1") == Jetto.app ]] ||
  { echo 'On a Mac: bash packaging/mac/sign.sh <Jetto.app>' >&2; exit 1; }
app=$1
bin=$app/Contents/MacOS
frameworks=$app/Contents/Frameworks
sign() {
  codesign --force --sign - --timestamp=none "$@"
}

# Extended attributes left by a copy can make codesign refuse the bundle.
xattr -cr "$app"
if [[ -f "$app/Contents/Resources/app.asar" ]]; then
  # Electron also ships the app shim and Squirrel's ShipIt. Sign every nested program before its containing framework.
  framework="$frameworks/Electron Framework.framework"
  for file in "$framework"/Libraries/*.dylib "$framework"/Helpers/* "$frameworks/Squirrel.framework/Resources/ShipIt"; do
    sign "$file"
  done
  for file in "$frameworks"/*.framework "$frameworks"/Jetto\ Helper*.app; do
    sign "$file"
  done
else
  extra=$(find "$app/Contents" -mindepth 1 \( -name '*.framework' -o -name '*.dylib' -o -name '*.bundle' -o -name '*.app' -o -name '*.xpc' \) -print)
  [[ -z $extra ]] || { echo "Unexpected nested code in the Tauri app: $extra" >&2; exit 1; }
fi
sign --identifier dev.jetto.desktop.engine "$bin/jetto-engine"
if [[ -f "$bin/jetto-dictation" ]]; then
  sign --identifier dev.jetto.desktop.dictation "$bin/jetto-dictation"
fi
sign "$app"
codesign --verify --deep --strict "$app"
