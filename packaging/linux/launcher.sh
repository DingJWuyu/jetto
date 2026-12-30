#!/bin/sh
# Keep the same menu and sign-in command as the old archive.
set -eu
here=$(dirname "$(readlink -f "$0")")
exec "$here/app/jetto" "$@"
