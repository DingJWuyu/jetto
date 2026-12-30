#!/bin/bash
# Ad-hoc signs an assembled Jetto.app, then packs it as a .dmg and a .tar.gz with their SHA-256.
# Runs on macOS only. Signs with no Apple certificate, no notarization and no hardened runtime.
# Uploads and publishes nothing.
#
#   bash packaging/mac/package.sh <path/to/Jetto.app> <arm64|x64> <empty output folder> [--signed]
#
# Makes in the output folder:
#   Jetto-macos-<arch>.tar.gz   the app, for install.sh and the updater
#   Jetto-macos-<arch>.dmg      the app with an Applications link, for browser downloads
#   SHA256SUMS-<arch>.txt         "<sha256>  <file>" for both
#
# sign.sh signs nested code first. Nothing in the bundle changes after that.

set -euo pipefail

say() { printf 'package: %s\n' "$*"; }
fail() { printf 'package: error: %s\n' "$*" >&2; exit 1; }

[[ $# -eq 3 || ( $# -eq 4 && $4 == --signed ) ]] || fail "use: package.sh <Jetto.app> <arm64|x64> <empty output folder> [--signed]"
app=$1 arch=$2 out=$3
[[ $(uname -s) == Darwin ]] || fail "this runs on macOS only"
case $arch in
  arm64) slice=arm64 ;;
  x64) slice=x86_64 ;;
  *) fail "arch is arm64 or x64, not $arch" ;;
esac
[[ $(basename "$app") == Jetto.app && -d $app && ! -L $app ]] || fail "$app is not a Jetto.app folder"
[[ -d $out && ! -L $out ]] || fail "$out is not a folder"
[[ -z $(find "$out" -mindepth 1 -print) ]] || fail "$out is not empty"
for tool in codesign spctl hdiutil ditto lipo shasum tar xattr plutil; do
  command -v "$tool" >/dev/null || fail "missing $tool"
done

app=$(cd "$app" && pwd -P)
out=$(cd "$out" && pwd -P)
macos=$app/Contents/MacOS
engine=$macos/jetto-engine
speech=$macos/jetto-dictation
main=$macos/jetto
name=Jetto-macos-$arch
work=$(mktemp -d "${TMPDIR:-/tmp}/jetto-package.XXXXXXXX")
mounted=""
cleanup() {
  # Detach only the image this script attached, by its own mount point.
  if [[ -n $mounted ]]; then hdiutil detach "$mounted" -quiet || hdiutil detach "$mounted" -force -quiet || true; fi
  rm -rf "$work"
}
trap cleanup EXIT

[[ $(find "$macos" -mindepth 1 | sort) == "$main"$'\n'"$speech"$'\n'"$engine" ]] ||
  fail "Contents/MacOS must hold exactly jetto, jetto-dictation and jetto-engine"
for bin in "$main" "$engine" "$speech"; do
  lipo "$bin" -verify_arch "$slice" || fail "$(basename "$bin") is not built for $slice"
done
plutil -lint "$app/Contents/Info.plist" >/dev/null

if [[ $# -eq 3 ]]; then
  say "signing ad-hoc ($arch), hardened runtime off"
  bash "$(dirname "$0")/sign.sh" "$app"
fi

# Checks one signed app: valid, strict, ad-hoc and without the hardened runtime.
check_app() {
  local target=$1 where=$2 details link copy
  codesign --verify --deep --strict --verbose=2 "$target" || fail "signature check failed ($where)"
  if [[ -f "$app/Contents/Resources/app.asar" ]]; then
    [[ -L "$target/Contents/Frameworks/Electron Framework.framework/Versions/Current" ]] || fail "missing framework link ($where)"
    while IFS= read -r -d '' link; do
      copy=$target/${link#"$app/"}
      [[ -L $copy && -e $copy && $(readlink "$copy") == "$(readlink "$link")" ]] || fail "changed link ($where): $copy"
    done < <(find "$app/Contents/Frameworks" -type l -print0)
  fi
  for bin in "$target/Contents/MacOS/"{jetto,jetto-engine,jetto-dictation} "$target"; do
    details=$(codesign --display --verbose=4 "$bin" 2>&1)
    grep -q '^Signature=adhoc$' <<<"$details" || fail "not ad-hoc signed: $bin ($where)"
    if grep -Eq '^CodeDirectory .*flags=.*runtime' <<<"$details"; then fail "hardened runtime is on: $bin ($where)"; fi
  done
  say "signature ok: $where"
}
check_app "$app" "the signed app"
codesign --display --verbose=2 "$app" 2>&1 | sed 's/^/  /'

# Gatekeeper is expected to reject an app that Apple has not notarized. Only logged, never a failure.
say "Gatekeeper assessment (a rejection is expected for an ad-hoc app):"
if spctl --assess --type execute -vv "$app" 2>&1 | sed 's/^/  /'; then
  say "note: spctl accepted the app. That is unusual for an ad-hoc build. Check the runner's settings."
fi

say "packing $name.tar.gz"
# COPYFILE_DISABLE keeps macOS tar from adding ._ files with extended attributes.
COPYFILE_DISABLE=1 tar -czf "$out/$name.tar.gz" -C "$(dirname "$app")" Jetto.app
mkdir "$work/tar"
tar -xzf "$out/$name.tar.gz" -C "$work/tar"
[[ $(find "$work/tar" -mindepth 1 -maxdepth 1) == "$work/tar/Jetto.app" ]] || fail "the archive holds more than Jetto.app"
check_app "$work/tar/Jetto.app" "unpacked from $name.tar.gz"

say "packing $name.dmg"
mkdir "$work/dmg"
ditto "$app" "$work/dmg/Jetto.app"
ln -s /Applications "$work/dmg/Applications"
# hdiutil on hosted runners sometimes fails with "Resource busy". Try a few times.
for attempt in 1 2 3 4 5; do
  if hdiutil create -quiet -volname Jetto -srcfolder "$work/dmg" -fs HFS+ -format UDZO \
    -imagekey zlib-level=9 -o "$out/$name.dmg"; then
    break
  fi
  rm -f "$out/$name.dmg"
  [[ $attempt -lt 5 ]] || fail "hdiutil create failed 5 times"
  say "hdiutil create failed, trying again in $((attempt * 5)) seconds"
  sleep $((attempt * 5))
done
hdiutil verify -quiet "$out/$name.dmg"
mkdir "$work/mount"
# -nobrowse and -noautoopen keep the image out of Finder: no window opens.
hdiutil attach -quiet -readonly -nobrowse -noautoopen -mountpoint "$work/mount" "$out/$name.dmg"
mounted=$work/mount
check_app "$mounted/Jetto.app" "inside $name.dmg"
[[ -L $mounted/Applications ]] || fail "the image has no Applications link"
hdiutil detach "$mounted" -quiet
mounted=""

if [[ -f "$app/Contents/Resources/app.asar" ]]; then
  for file in "$out/$name.tar.gz" "$out/$name.dmg"; do
    size=$(wc -c < "$file")
    (( size > 0 && size <= 160000000 )) || fail "$(basename "$file") has $size bytes (limit 160000000)"
  done
fi

(cd "$out" && shasum -a 256 "$name.tar.gz" "$name.dmg") >"$out/SHA256SUMS-$arch.txt"
(cd "$out" && shasum -a 256 --check --strict "SHA256SUMS-$arch.txt")
say "done:"
ls -l "$out"
