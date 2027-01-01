#!/usr/bin/env bash
# Installs the Linux downloads in a clean container and starts each on a virtual screen, with the pretend agent.
# Leaves a picture of every window. The workflows run it in the systems that Jetto promises to work on.
#   bash packaging/linux/test-start.sh <folder with the downloads> <out folder>
# Only as root in a container that is thrown away: it installs packages and adds a user.
set -euo pipefail
archive=Jetto-linux-x64.tar.xz
from=$(readlink -f "$1")
out=$(readlink -f "$2")
[ -e /.dockerenv ] || { echo 'Only in a container.' >&2; exit 1; }
# shellcheck disable=SC1091 # what this system is
. /etc/os-release
echo "== $PRETTY_NAME, $(ldd --version 2>&1 | head -1)"

mkdir -p "$out"; chmod 777 "$out"
portable_first=false
if [[ $ID == fedora || $ID:$VERSION_ID == debian:12 ]]; then
  portable_first=true
  # The host unpacked the archive. Neither the test tools nor Jetto has installed any libraries yet.
  tools=$(mktemp -d)
  cat > "$tools/zenity" <<'DIALOG'
#!/bin/sh
printf '%s\n' "$@" > "$HOME/dialog"
DIALOG
  chmod +x "$tools/zenity"
  copies=("$from/Jetto/jetto" "$from/Jetto-linux-x64.AppImage")
  for copy in "${copies[@]}"; do
    home=$(mktemp -d)
    log="$out/${copy##*/}-missing.txt"
    if env HOME="$home" PATH="$tools:$PATH" JETTO_DATA="$home/data" APPIMAGE_EXTRACT_AND_RUN=1 \
      "$copy" --fake > "$log" 2>&1; then echo "$copy started without NSS"; exit 1; fi
    cat "$log"
    for file in "$log" "$home/dialog"; do
      grep -Fq "Jetto can't start." "$file"
      grep -Fq libnspr4.so "$file"
      grep -Fq libnss3.so "$file"
      grep -Fq 'package manager' "$file"
    done
  done
fi

# The engine opens it only when a service needs a key, so neither the start nor ldd would miss it.
has_keyring_library() {
  ldconfig -p | grep -F libsecret-1.so.0 || { echo 'libsecret is missing'; exit 1; }
}

install_package() {
  if command -v apt-get >/dev/null; then
    apt-get install --yes --no-install-recommends "$from"/jetto_*_amd64.deb
  else
    dnf install --assumeyes "$from"/jetto-*.x86_64.rpm
    rpm --verify jetto
    # On Fedora it came with the portable copies already. The package has to ask for it itself.
    rpm -q --requires jetto | grep '^libsecret' || { echo 'The package does not ask for libsecret'; exit 1; }
  fi
  has_keyring_library
}

if command -v apt-get >/dev/null; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
fi
if $portable_first; then
  # Use the packages from README.md alone. The uninstall entry point loads the window without a display.
  if [[ $ID == fedora ]]; then
    dnf install --assumeyes --setopt=install_weak_deps=False gtk3 nss nspr alsa-lib mesa-libgbm cups-libs libsecret util-linux xdg-utils
  else
    apt-get install --yes --no-install-recommends libgtk-3-0 libnss3 libnspr4 libasound2 libgbm1 libcups2 libsecret-1-0 util-linux xdg-utils
  fi
  has_keyring_library
  for copy in "${copies[@]}"; do
    home=$(runuser -u nobody -- mktemp -d)
    runuser -u nobody -- touch "$home/startup.txt"
    runuser -u nobody -- env HOME="$home" JETTO_DATA="$home" APPIMAGE_EXTRACT_AND_RUN=1 "$copy" --fake --uninstall
    test ! -e "$home/startup.txt"
    echo "ok   $copy loaded with the documented dependencies"
  done
else
  install_package
fi
if command -v apt-get >/dev/null; then
  apt-get install --yes --no-install-recommends xvfb xauth imagemagick dbus procps desktop-file-utils fonts-dejavu-core xz-utils \
    libegl1 libgl1 libgles2 libgl1-mesa-dri xdotool xclip
else
  dnf install --assumeyes xorg-x11-server-Xvfb xorg-x11-xauth ImageMagick dbus-daemon procps-ng desktop-file-utils dejavu-sans-fonts util-linux tar gzip xz xdotool xclip
fi
useradd --create-home tester
install -m 755 "$from/Jetto-linux-x64.AppImage" /home/tester/
tar -xf "$from/$archive" -C /home/tester
mkdir -p /home/tester/.jetto
echo keep > /home/tester/.jetto/keep
chown -R tester /home/tester

cat > /home/tester/start.sh <<'START'
set -euo pipefail
name=$1 out=$2; shift 2
top=$(mktemp -d /tmp/jetto.XXXXXX)
mkdir -m 700 "$top/data" "$top/run"
# 0,0 is on the virtual screen. JETTO_DATA keeps it apart from any other Jetto.
export JETTO_DATA=$top/data JETTO_POS=0,0 XDG_RUNTIME_DIR=$top/run HOME=$top GIT_CONFIG_NOSYSTEM=1
# A container has no FUSE.
export APPIMAGE_EXTRACT_AND_RUN=1
# The AppImage has a launcher of its own. Only signal this test's process group.
setsid "$@" --fake > "$out/$name.txt" 2>&1 &
app=$!
stop() {
  kill -- "-$app" 2>/dev/null || true
  wait "$app" 2>/dev/null || true
  local engine=/opt/jetto/jetto-engine
  if [[ ! -x $engine ]]; then engine=/home/tester/Jetto/app/jetto-engine; fi
  # The running engine can rename a file while --stop checks the data folder.
  for _ in {1..10}; do
    if "$engine" --stop; then return; fi
    sleep 0.3
  done
  "$engine" --stop
}
trap stop EXIT

# Ctrl+A in the empty follow-up box selects the chat. Its last line must be the reply, without "say:".
answer() {
  local window chat
  window=$(xdotool search --onlyvisible --name 'Jetto$')
  xdotool windowfocus --sync "$window"
  xdotool type --delay 10 'say: Sweet cherries'
  xdotool key Return
  for _ in {1..30}; do
    sleep 0.3
    xdotool key --delay 40 ctrl+a ctrl+c
    chat=$(timeout 2 xclip -o -selection clipboard 2>/dev/null || true)
    if [[ $chat == *$'\nTest agent:\nSweet cherries' ]]; then
      xdotool key Escape
      sleep 0.3
      import -window root "$out/$name-answer.png"
      echo "ok   $name: the test agent answered in the chat"
      return
    fi
  done
  echo "$name did not show the agent's answer"
  return 1
}

colours=0
for _ in $(seq 60); do
  sleep 1
  kill -0 "$app" 2>/dev/null || { echo "$name ended by itself"; cat "$out/$name.txt"; exit 1; }
  [ -S "$JETTO_DATA/engine.sock" ] || continue
  import -window root "$out/$name.png"
  # An empty page has a few colours. The page with its letters and icons has hundreds.
  colours=$(identify -format %k "$out/$name.png")
  if [ "$colours" -gt 200 ]; then
    # The first picture can be half a page.
    sleep 5; import -window root "$out/$name.png"
    kill -0 "$app"
    test -S "$JETTO_DATA/engine.sock"
    if flock -n "$JETTO_DATA/engine.lock" true; then echo "$name lost its engine"; exit 1; fi
    colours=$(identify -format %k "$out/$name.png")
    test "$colours" -gt 200
    echo "ok   $name: the engine runs and the page is drawn ($colours colours)"
    answer
    exit 0
  fi
done
echo "$name drew nothing in a minute ($colours colours)"; cat "$out/$name.txt"; exit 1
START

failed=0
try() { # <name> <program>
  runuser -u tester -- xvfb-run --auto-servernum --server-args='-screen 0 1280x800x24' \
    dbus-run-session -- bash /home/tester/start.sh "$1-$ID-$VERSION_ID" "$out" "$2" || failed=1
}
try appimage /home/tester/Jetto-linux-x64.AppImage
try folder /home/tester/Jetto/jetto

if $portable_first; then install_package; fi
test "$(readlink -f /usr/bin/jetto)" = /opt/jetto/jetto
desktop-file-validate /usr/share/applications/dev.jetto.desktop
test "$(stat -c '%u:%g:%a' /opt/jetto/chrome-sandbox)" = 0:0:4755
for file in jetto jetto-engine jetto-dictation chrome_crashpad_handler; do test -x "/opt/jetto/$file"; done
for file in LICENSE LICENSES.chromium.html resources/app.asar locales/en-US.pak; do test -s "/opt/jetto/$file"; done
try package /usr/bin/jetto

runuser -u tester -- env HOME=/home/tester bash /home/tester/Jetto/add-to-menu
desktop-file-validate /home/tester/.local/share/applications/dev.jetto.desktop
runuser -u tester -- env HOME=/home/tester bash /home/tester/Jetto/add-to-menu --remove
if command -v apt-get >/dev/null; then
  apt-get remove --yes jetto
else
  dnf remove --assumeyes jetto
fi
test ! -e /opt/jetto
test ! -L /usr/bin/jetto
test ! -e /usr/share/applications/dev.jetto.desktop
test ! -e /usr/share/icons/hicolor/256x256/apps/dev.jetto.png
test "$(cat /home/tester/.jetto/keep)" = keep
echo "Removed the package and kept the user's data."
exit "$failed"
