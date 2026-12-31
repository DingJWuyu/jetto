#!/bin/sh
# Keep the same menu and sign-in command as the old archive.
set -eu
here=$(readlink -f "$0")
here=${here%/*}
# shellcheck disable=SC1091 # bundle.sh places the shared check beside the program.
. "$here/app/portable.sh"
check_libraries "$here/app/jetto"
if sandbox_blocked "$here/app/jetto" "$here/app/chrome-sandbox"; then set -- --no-sandbox "$@"; fi
exec "$here/app/jetto" "$@"
