#!/bin/sh
# Installs Jetto on macOS from GitHub Releases, or from a folder you already downloaded.
#
#   curl -fsSL <address of this script> | sh
#   curl -fsSLO <address of this script>; less install.sh; sh install.sh     (read it first)
#
# Settings, all optional:
#   JETTO_VERSION=0.2.0            install this version instead of the latest release
#   JETTO_DIR="$HOME/Applications"  install into this folder
#   JETTO_FROM=/path/to/folder     use Jetto-macos-<arch>.tar.gz and SHA256SUMS.txt from this
#                                    folder instead of downloading them (for testing a build)
#
# What it does: get the app archive and SHA256SUMS.txt, check the SHA-256, check the app's
# ad-hoc code signature, copy Jetto.app into /Applications if you can write there, otherwise
# into ~/Applications, remove the quarantine flag from the app it installed (only if there is
# one), and print each step.
# What it does not do: use sudo, change Gatekeeper or other system settings, touch other apps.
#
# Jetto is ad-hoc signed and not notarized by Apple. The checksum comes from the same release
# as the app, so it catches a broken download, not a replaced release.
#
# Everything runs inside main(), called on the last line, so a cut-off download does nothing.

set -eu

# The project on GitHub, as owner/name. Empty: there are no releases yet, so only JETTO_FROM works.
REPO=""
APP="Jetto.app"
ID="dev.jetto.desktop"

say() { printf '%s\n' "jetto: $*"; }
fail() { printf '%s\n' "jetto: error: $*" >&2; exit 1; }

# Prints a value from an app's Info.plist, or nothing.
plist_value() {
    /usr/libexec/PlistBuddy -c "Print :$2" "$1/Contents/Info.plist" 2>/dev/null || true
}

tmp=""
staged=""
old=""
target=""
cleanup() {
    # Only paths this script created. If it stopped mid-swap, the previous version goes back.
    if [ -n "$old" ] && [ -d "$old" ] && [ ! -e "$target" ]; then mv "$old" "$target"; fi
    if [ -n "$staged" ] && [ -d "$staged" ]; then rm -rf "$staged"; fi
    if [ -n "$tmp" ] && [ -d "$tmp" ]; then rm -rf "$tmp"; fi
}

main() {
    [ "$(uname -s)" = "Darwin" ] || fail "this script is for macOS."

    # The minimum version in the application bundle.
    system="$(sw_vers -productVersion)"
    major="${system%%.*}"
    minor="${system#*.}"
    [ "$minor" != "$system" ] || minor=0
    minor="${minor%%.*}"
    if [ "$major" -lt 13 ] || { [ "$major" -eq 13 ] && [ "$minor" -lt 3 ]; }; then
        fail "Jetto needs macOS 13.3 or newer. This Mac has $system. Nothing was installed."
    fi

    case "$(uname -m)" in
        arm64) arch="arm64" ;;
        x86_64)
            # A shell running under Rosetta on Apple Silicon reports x86_64. Prefer the native app.
            if [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = "1" ]; then arch="arm64"; else arch="x64"; fi ;;
        *) fail "unknown processor: $(uname -m)" ;;
    esac
    archive="Jetto-macos-${arch}.tar.gz"

    for tool in curl shasum tar codesign ditto xattr find /usr/libexec/PlistBuddy; do
        command -v "$tool" >/dev/null 2>&1 || fail "missing $tool (it normally comes with macOS)"
    done

    tmp="$(mktemp -d "${TMPDIR:-/tmp}/jetto.XXXXXX")"
    trap cleanup EXIT
    trap 'exit 1' HUP INT TERM

    if [ -n "${JETTO_FROM:-}" ]; then
        [ -f "$JETTO_FROM/$archive" ] || fail "$JETTO_FROM/$archive not found"
        [ -f "$JETTO_FROM/SHA256SUMS.txt" ] || fail "$JETTO_FROM/SHA256SUMS.txt not found"
        cp "$JETTO_FROM/$archive" "$JETTO_FROM/SHA256SUMS.txt" "$tmp/"
        origin="$JETTO_FROM"
        say "using $archive and SHA256SUMS.txt from $origin"
    else
        [ -n "$REPO" ] || fail "Jetto has no releases to download yet. Set JETTO_FROM to a folder with a build."
        if [ -n "${JETTO_VERSION:-}" ]; then
            case "$JETTO_VERSION" in
                *[!0-9.]* | .* | *. | *..* | "") fail "JETTO_VERSION looks like 1.2.3, not $JETTO_VERSION" ;;
            esac
            origin="https://github.com/${REPO}/releases/download/v${JETTO_VERSION}"
        else
            origin="https://github.com/${REPO}/releases/latest/download"
        fi
        say "downloading $archive from $origin"
        curl -fsSL --proto '=https' --tlsv1.2 -o "$tmp/$archive" "$origin/$archive" \
            || fail "could not download $origin/$archive"
        curl -fsSL --proto '=https' --tlsv1.2 -o "$tmp/SHA256SUMS.txt" "$origin/SHA256SUMS.txt" \
            || fail "could not download $origin/SHA256SUMS.txt"
    fi

    # Lines look like "<64 hex>  Jetto-macos-arm64.tar.gz". Exactly one must name the archive.
    matches="$(awk -v f="$archive" '$2 == f || $2 == "*" f { n++ } END { print n + 0 }' "$tmp/SHA256SUMS.txt")"
    [ "$matches" = "1" ] || fail "SHA256SUMS.txt lists $archive $matches times, expected once"
    expected="$(awk -v f="$archive" '$2 == f || $2 == "*" f { print tolower($1) }' "$tmp/SHA256SUMS.txt")"
    case "$expected" in
        *[!0-9a-f]* | "") fail "SHA256SUMS.txt has no valid SHA-256 for $archive" ;;
    esac
    [ "${#expected}" -eq 64 ] || fail "SHA256SUMS.txt has no valid SHA-256 for $archive"
    actual="$(shasum -a 256 "$tmp/$archive" | awk '{ print tolower($1) }')"
    [ "$expected" = "$actual" ] || fail "SHA-256 mismatch. Expected $expected, got $actual. Nothing was installed."
    say "SHA-256 ok: $actual"

    mkdir "$tmp/unpacked"
    tar -xzf "$tmp/$archive" -C "$tmp/unpacked"
    if [ ! -d "$tmp/unpacked/$APP" ] || [ -L "$tmp/unpacked/$APP" ]; then fail "$APP not found in the archive"; fi
    [ "$(plist_value "$tmp/unpacked/$APP" CFBundleIdentifier)" = "$ID" ] || fail "the archive does not hold Jetto"

    # Apple Silicon refuses to run code without a valid signature, ad-hoc is enough.
    codesign --verify --deep --strict "$tmp/unpacked/$APP" 2>/dev/null \
        || fail "the app's code signature is broken. Nothing was installed. Please report this."
    say "code signature ok (ad-hoc; Jetto is not notarized by Apple)"

    if [ -n "${JETTO_DIR:-}" ]; then
        dest="$JETTO_DIR"
    elif [ -w "/Applications" ]; then
        dest="/Applications"
    else
        dest="$HOME/Applications"
    fi
    mkdir -p "$dest"
    [ -w "$dest" ] || fail "cannot write to $dest. Set JETTO_DIR to a folder you own."
    target="$dest/$APP"

    if [ -L "$target" ]; then
        fail "$target is a link. Remove it yourself, then run this again."
    fi
    if [ -e "$target" ]; then
        [ "$(plist_value "$target" CFBundleIdentifier)" = "$ID" ] \
            || fail "$target is not Jetto. Move it away yourself, then run this again."
        if pgrep -x jetto >/dev/null 2>&1; then
            fail "Jetto is running. Quit it first, then run this again. Nothing was changed."
        fi
    fi

    # Copy next to the destination first, so the final step is a rename on the same disk.
    staged="$dest/.Jetto.app.new-$$"
    ditto "$tmp/unpacked/$APP" "$staged"

    # The quarantine flag only exists when the archive came from a browser or another app that
    # sets it. Remove it from this copy only, never from other apps. A framework holds links, and
    # without -s the mark of a link stays while that of its target is removed twice, which fails.
    flagged="$(find "$staged" -xattrname com.apple.quarantine | wc -l | tr -d ' ')"
    if [ "$flagged" != "0" ]; then
        find "$staged" -xattrname com.apple.quarantine -exec xattr -d -s com.apple.quarantine {} +
        say "removed the quarantine flag from the installed app ($flagged files)"
    else
        say "no quarantine flag to remove"
    fi
    codesign --verify --deep --strict "$staged" 2>/dev/null \
        || fail "the copied app's signature is broken. Nothing was installed."

    previous=""
    if [ -e "$target" ]; then
        previous="$(plist_value "$target" CFBundleShortVersionString)"
        old="$dest/.Jetto.app.old-$$"
        mv "$target" "$old"
        if ! mv "$staged" "$target"; then
            mv "$old" "$target"
            fail "could not put the new app in place. Your previous Jetto (${previous:-unknown}) is back."
        fi
        staged=""
        rm -rf "$old"
        old=""
        say "replaced Jetto ${previous:-unknown}"
    else
        mv "$staged" "$target"
        staged=""
    fi

    version="$(plist_value "$target" CFBundleShortVersionString)"
    say "installed Jetto ${version:-unknown} ($arch) to $target"
    say "from $origin"
    say "open it from $dest, or run: open \"$target\""
}

main "$@"
