#!/usr/bin/env bash
# Two disposable desktops. Keep X11 without a compositor so its first exposed frame can be seen.
set -euo pipefail
export XDG_RUNTIME_DIR
XDG_RUNTIME_DIR=$(mktemp -d)
trap 'rm -rf "$XDG_RUNTIME_DIR"' EXIT

unset WAYLAND_DISPLAY WAYLAND_SOCKET
export XDG_SESSION_TYPE=x11
xvfb-run -a -s '-screen 0 1600x1000x24' dbus-run-session -- bash -ec '
  if [[ "$2" == all || ",$2," == *,paid,* ]]; then
    printf made-up | gnome-keyring-daemon --unlock --components=secrets > /dev/null
    printf made-up | secret-tool store --label=Check entry "Jetto test check"
    secret-tool clear entry "Jetto test check"
  fi
  openbox --sm-disable &
  wm=$!
  trap "kill $wm" EXIT
  node ui/test/e2e/run.mjs "$1" --electron --only "$2"
' bash "$1" "$2"

wayland=()
for flow in place chat-desktop tab-place; do
  if [[ "$2" == all || ,$2, == *,"$flow",* ]]; then wayland+=("$flow"); fi
done
if ((${#wayland[@]})); then
  unset DISPLAY
  export XDG_SESSION_TYPE=wayland WAYLAND_DISPLAY=jetto-test
  dbus-run-session -- bash -ec '
    weston --no-config --backend=headless-backend.so --renderer=pixman --width=1600 --height=1000 --idle-time=0 --socket="$WAYLAND_DISPLAY" &
    wm=$!
    trap "kill $wm" EXIT
    for n in {1..200}; do [[ -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" ]] && break; sleep 0.05; done
    test -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY"
    E2E_OUT="$E2E_OUT/wayland" node ui/test/e2e/run.mjs "$1" --electron --only "$2"
  ' bash "$1" "$(IFS=,; echo "${wayland[*]}")"
fi
