#!/bin/sh
# Puts Jetto in the menu of your desktop, only for you. Changes nothing else and starts nothing.
#   sh add-to-menu            beside jetto in the unpacked archive
#   sh add-to-menu --remove   takes it away again
# The AppImage does the same with --add-to-menu and --remove-from-menu, see AppRun.
set -eu
here=$(dirname "$(readlink -f "$0")")
program=${JETTO_MENU_PROGRAM:-$here/jetto}
icon=${JETTO_MENU_ICON:-$here/jetto.png}
share=${XDG_DATA_HOME:-}
# A place that isn't written in full doesn't count, says the standard for it.
case $share in /*) ;; *) share=$HOME/.local/share ;; esac
entry=$share/applications/dev.jetto.desktop
picture=$share/icons/hicolor/256x256/apps/dev.jetto.png

fresh() { # Lets the menu look again, where the desktop has this.
  if command -v update-desktop-database >/dev/null 2>&1; then update-desktop-database "$share/applications" >/dev/null 2>&1 || true; fi
}

case ${1:-} in
  '') ;;
  --remove)
    rm -f "$entry" "$picture"
    fresh
    echo 'Jetto is out of the menu.'
    exit 0 ;;
  *)
    echo "Use: $0 [--remove]" >&2
    exit 2 ;;
esac

if [ ! -x "$program" ] || [ ! -f "$icon" ]; then echo "Jetto isn't at $program" >&2; exit 1; fi
case $program in *'
'*) echo 'The name of this folder has a line break in it, and a menu entry cannot hold that.' >&2; exit 1 ;; esac
# How a menu entry writes a path with spaces, quotes, a dollar or a percent sign.
quoted=$(printf '%s' "$program" | sed -e 's/[\\]/\\\\\\\\/g' -e 's/["`$]/\\\\&/g' -e 's/%/%%/g')
umask 022
mkdir -p "$share/applications" "$share/icons/hicolor/256x256/apps"
cp "$icon" "$picture.new"
mv -f "$picture.new" "$picture"
printf '%s\n' '[Desktop Entry]' 'Type=Application' 'Name=Jetto' 'Comment=Work with coding agents' \
  "Exec=\"$quoted\"" 'Icon=dev.jetto' 'Terminal=false' 'Categories=Development;' > "$entry.new"
mv -f "$entry.new" "$entry"
fresh
echo "Jetto is in the menu. It starts $program, so do this again after you move it."
