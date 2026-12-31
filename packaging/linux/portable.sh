#!/bin/sh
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
  # The running window explains a refused update. No dialog should hold up its helper.
  case ${2:-} in --version | --finish-update) exit 127 ;; esac
  if command -v zenity >/dev/null; then zenity --error --title=Jetto --text="$message"
  elif command -v kdialog >/dev/null; then kdialog --title Jetto --error "$message"
  elif command -v notify-send >/dev/null; then notify-send Jetto "$message"
  elif command -v xmessage >/dev/null; then xmessage -center "$message"
  fi
  exit 127
}
