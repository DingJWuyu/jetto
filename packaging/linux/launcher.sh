#!/bin/sh
# Keep the same menu and sign-in command as the old archive.
set -eu
here=$(dirname "$(readlink -f "$0")")
# shellcheck disable=SC1091 # bundle.sh places the shared check beside the program.
. "$here/app/portable.sh"
check_libraries "$here/app/jetto" "${1:-}"
exec "$here/app/jetto" "$@"
