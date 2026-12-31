#!/bin/sh
# Chromium checks this before any of our window code can run. The AppImage keeps its name across mounts.
sandbox_blocked() {
  unset JETTO_SANDBOX
  [ "$(cat /proc/sys/kernel/apparmor_restrict_unprivileged_userns 2>/dev/null)" = 1 ] || return 1
  if [ -f "$2" ] && [ "$(stat -Lc '%u:%a' "$2")" = 0:4755 ]; then return 1; fi
  hash=$(printf '%s' "$1" | sha256sum | cut -c1-8)
  [ ! -f "/etc/apparmor.d/dev.jetto.$hash" ] || return 1
  export JETTO_SANDBOX=blocked
}

# A menu hides the dynamic loader's error. Show all missing libraries before starting the window.
check_libraries() {
  separator=
  missing=$(LC_ALL=C ldd "$1" 2>/dev/null | while read -r name arrow path; do
    if [ "$arrow" = '=>' ] && [ "$path" = 'not found' ]; then
      printf '%s%s' "$separator" "$name"
      separator=', '
    fi
  done)
  [ -n "$missing" ] || return 0
  message="Jetto can't start. This system is missing $missing. Install these libraries with your system's package manager."
  printf '%s\n' "$message" >&2
  if command -v zenity >/dev/null; then zenity --error --title=Jetto --text="$message"
  elif command -v kdialog >/dev/null; then kdialog --title Jetto --error "$message"
  elif command -v notify-send >/dev/null; then notify-send Jetto "$message"
  elif command -v xmessage >/dev/null; then xmessage -center "$message"
  fi
  exit 127
}
