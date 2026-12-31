#!/bin/sh
# Keep the same menu and sign-in command as the old archive.
set -eu
# The exchange can remove the folder this shell stands in. After that a relative name finds nothing.
here=$(readlink -f "$0")
here=${here%/*}
# Loading Electron during the exchange can leave it looking for libraries in the old folder.
case ${1:-} in
  --version | --finish-update) ;;
  *)
    lock=${JETTO_DATA:-${HOME:-}/.jetto}/update/working.lock
    if [ -f "$lock" ] && [ -r "$lock" ] && command -v flock >/dev/null; then
      # The helper may remove the file before the shell opens it. Only a timeout stops this start.
      { flock -w 120 9 || [ "$?" -ne 1 ] || exit 0; } 2>/dev/null 9<"$lock" || :
    fi
    ;;
esac
# Electron stops with a window of its own when the current folder is gone.
readlink -f . >/dev/null || cd /
# shellcheck disable=SC1091 # bundle.sh places the shared check beside the program.
. "$here/app/portable.sh"
check_program "$here/app/jetto" "${1:-}"
# The updater reads its two modes from the first argument, so this one goes to the end.
if sandbox_blocked "$here/app/jetto" "$here/app/chrome-sandbox"; then set -- "$@" --no-sandbox; fi
exec "$here/app/jetto" "$@"
