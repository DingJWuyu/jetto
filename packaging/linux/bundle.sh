#!/usr/bin/env bash
# Packs the folder that packaging/linux/package.py made into the four Linux downloads:
#   Jetto-linux-x64.AppImage   one file, kept mounted for the engine by AppRun
#   jetto_<version>_amd64.deb  installs to /opt/jetto, with a menu entry and /usr/bin/jetto
#   Jetto-linux-x64.tar.xz     a Jetto/ folder to unpack anywhere (.tar.gz for Tauri)
#   jetto-<version>-1.x86_64.rpm  the files of the .deb, for Fedora and others with rpm
# and SHA256SUMS.txt for those four. Runs on Ubuntu or Debian (dpkg-deb, dpkg-shlibdeps, mksquashfs, rpmbuild).
# They need at least the C library of the system that built the programs, see linux-build.yml.
# Installs, starts and signs nothing.
#
#   bash packaging/linux/bundle.sh [--electron [--fast]] <folder from package.py> <version> <AppImage runtime> <empty out folder>
#
# <AppImage runtime> is the type2 runtime from github.com/AppImage/type2-runtime, already checked
# against its SHA-256 by the caller. It is only copied in front of the image, never run here.
# SOURCE_DATE_EPOCH (seconds) sets every file time, so the same inputs give the same bytes.
set -euo pipefail
umask 022

electron=false fast=false
if [[ ${1:-} == --electron ]]; then
  electron=true
  shift
  if [[ ${1:-} == --fast ]]; then fast=true; shift; fi
fi
if [ "$#" -ne 4 ]; then
  echo "Use: bundle.sh [--electron [--fast]] <folder from package.py> <version> <AppImage runtime> <empty out folder>" >&2
  exit 2
fi
src=$1 version=$2 runtime=$3 out=$4
: "${SOURCE_DATE_EPOCH:?Set SOURCE_DATE_EPOCH, for example to the commit time}"
export SOURCE_DATE_EPOCH

stop() { echo "$1" >&2; exit 1; }
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || stop "Expected a three-part version, not $version"
[ "$(uname -s)" = Linux ] || stop "Pack on Linux, so the modes and owners are right."
if [ ! -d "$out" ] || [ -n "$(ls -A "$out")" ]; then stop "The out folder must exist and be empty."; fi
[ -s "$runtime" ] || stop "No AppImage runtime at $runtime"
for tool in dpkg-deb dpkg-shlibdeps mksquashfs unsquashfs rpmbuild rpm tar gzip xz sha256sum desktop-file-validate; do
  command -v "$tool" >/dev/null || stop "Missing $tool"
done

# Exactly what package.py makes. Its desktop entry names the build folder, so it stays behind.
expected='LICENSE.txt
THIRD_PARTY.md
dev.jetto.desktop
jetto
jetto-dictation
jetto-engine
jetto.png
third-party.txt'
if $electron; then
  expected="$expected chrome-sandbox chrome_crashpad_handler resources/app.asar locales/en-US.pak LICENSE LICENSES.chromium.html"
  [ -z "$(find "$src" ! -type d ! -type f -print -quit)" ] || stop "Unexpected link or special file in $src"
else
  [ "$(cd "$src" && LC_ALL=C ls -A)" = "$expected" ] || stop "Unexpected files in $src"
fi
for name in $expected; do
  if [ -L "$src/$name" ] || [ ! -f "$src/$name" ] || [ ! -s "$src/$name" ]; then stop "$name is missing or empty"; fi
done
programs=(jetto jetto-engine jetto-dictation)
texts=(LICENSE.txt THIRD_PARTY.md third-party.txt)

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

entry() { # <Exec> : a desktop entry for the menu
  printf '%s\n' '[Desktop Entry]' 'Type=Application' 'Name=Jetto' 'Comment=Work with coding agents' \
    "Exec=$1" 'Icon=dev.jetto' 'Terminal=false' 'Categories=Development;'
}

# Copies the programs and texts into a folder: programs 755, the rest 644.
fill() {
  mkdir -p "$1"
  if $electron; then
    cp -a "$src/." "$1/"
    rm "$1/dev.jetto.desktop" "$1/jetto.png"
    find "$1" -type d -exec chmod 755 {} +
    return
  fi
  for name in "${programs[@]}"; do install -m 755 "$src/$name" "$1/$name"; done
  for name in "${texts[@]}"; do install -m 644 "$src/$name" "$1/$name"; done
}

stamp() { find "$1" -exec touch -h -d "@$SOURCE_DATE_EPOCH" {} +; }

# Test copies do not go to users. Pack them quickly, with the same formats and permissions.
archive=Jetto-linux-x64.tar.gz
compress=(gzip -9 -n)
deb_options=(-Zxz)
squash=()
rpm_payload=
if $electron; then
  archive=Jetto-linux-x64.tar.xz
  compress=(xz -9e -T1)
  # With 1 MiB blocks the mounted window took over a second to accept its first letter.
  squash=(-Xcompression-level 22 -b 256K)
  rpm_payload='%global _binary_payload w9.xzdio'
  if $fast; then
    compress=(xz -1 -T1)
    squash=(-Xcompression-level 1 -b 256K)
    deb_options=(-Zxz -z1)
    rpm_payload='%global _binary_payload w1.xzdio'
  fi
fi

# ---------- The archive
pack_archive() {
  local folder=$work/tar/Jetto
  if $electron; then
    fill "$folder/app"
    for name in "${texts[@]}"; do mv "$folder/app/$name" "$folder/"; done
    install -m 755 "$here/launcher.sh" "$folder/jetto"
    install -m 644 "$here/portable.sh" "$folder/app/portable.sh"
  else
    fill "$folder"
  fi
  install -m 644 "$src/jetto.png" "$folder/jetto.png"
  install -m 755 "$here/menu.sh" "$folder/add-to-menu"
  stamp "$work/tar"
  tar --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$SOURCE_DATE_EPOCH" --format=gnu \
    -C "$work/tar" -cf - Jetto | "${compress[@]}" > "$out/$archive"
}

# The archive and the AppImage share no working files with the system packages.
# ---------- .deb
deb=$work/deb
fill "$deb/opt/jetto"
install -D -m 644 "$src/jetto.png" "$deb/usr/share/icons/hicolor/256x256/apps/dev.jetto.png"
mkdir -p "$deb/usr/share/applications" "$deb/usr/bin" "$deb/usr/share/doc/jetto" "$deb/DEBIAN"
entry /opt/jetto/jetto > "$deb/usr/share/applications/dev.jetto.desktop"
desktop-file-validate "$deb/usr/share/applications/dev.jetto.desktop"
ln -s /opt/jetto/jetto "$deb/usr/bin/jetto"
{
  echo 'Jetto is licensed under the Apache License 2.0, below.'
  echo 'The components it uses, and their licences, are in /opt/jetto/third-party.txt.'
  echo
  cat "$src/LICENSE.txt"
} > "$deb/usr/share/doc/jetto/copyright"
# The libraries the programs link, as package names of the system that built them.
mkdir -p "$work/shlibs/debian"
printf 'Source: jetto\n\nPackage: jetto\nArchitecture: amd64\n' > "$work/shlibs/debian/control"
libs=()
deb_tray='libayatana-appindicator3-1, '
rpm_tray='Recommends: libayatana-appindicator-gtk3'
tray='The tray icon needs an AppIndicator library (recommended).'
if $electron; then
  # Only an installation owned by root can provide the setuid sandbox.
  chmod 4755 "$deb/opt/jetto/chrome-sandbox"
  libs=("-l$deb/opt/jetto")
  deb_tray='' tray=''
  # libffmpeg.so is private to Electron. AutoProv is off so RPM cannot satisfy that dependency itself.
  rpm_tray='Requires: gtk3, xdg-utils, util-linux
%global __requires_exclude ^libffmpeg[.]so'
fi
depends=$(cd "$work/shlibs" && dpkg-shlibdeps -O "${libs[@]}" "${programs[@]/#/$deb/opt/jetto/}" | sed -n 's/^shlibs:Depends=//p')
[ -n "$depends" ] || stop "dpkg-shlibdeps found no libraries"
if $electron; then
  [[ $depends == *libgtk-3-0* ]] || depends+=', libgtk-3-0'
  # The tray and the dark mode of the desktop are read with gdbus.
  depends+=', xdg-utils, util-linux, libglib2.0-bin'
fi
size=$(du -sk --exclude=DEBIAN "$deb" | cut -f1)
cat > "$deb/DEBIAN/control" <<EOF
Package: jetto
Version: $version
Architecture: amd64
Maintainer: Jetto <jetto@localhost>
Installed-Size: $size
Depends: $depends
Recommends: ${deb_tray}git, libnotify-bin, curl, pkexec | policykit-1
Section: devel
Priority: optional
Description: Desktop app that runs coding agents side by side
 Jetto runs coding agents such as Claude Code and Codex side by side,
 each in its own task. The agents themselves are installed separately.
${tray:+ $tray}
EOF
stamp "$deb"
pack_deb() {
  dpkg-deb --root-owner-group "${deb_options[@]}" --build "$deb" "$out/jetto_${version}_amd64.deb" >/dev/null
}

# ---------- .rpm, from the files of the .deb. It asks for the libraries by their own names, which rpm finds in the programs.
mkdir -p "$work/rpm/tree" "$work/rpm/top"
cp -a "$deb/opt" "$deb/usr" "$work/rpm/tree/"
rm -r "$work/rpm/tree/usr/share/doc"
cat > "$work/rpm/jetto.spec" <<EOF
Name: jetto
Version: $version
Release: 1
Summary: Desktop app that runs coding agents side by side
License: Apache-2.0
AutoProv: no
$rpm_tray
$rpm_payload
Recommends: git
Recommends: curl
Recommends: libnotify
# The programs stay byte for byte those of the other downloads.
%global debug_package %{nil}
%global __os_install_post %{nil}
%global _build_id_links none
%global use_source_date_epoch_as_buildtime 1
%global clamp_mtime_to_source_date_epoch 1
%global _buildhost jetto

%description
Jetto runs coding agents such as Claude Code and Codex side by side,
each in its own task. The agents themselves are installed separately.
$tray

%install
mkdir -p "%{buildroot}"
cp -a "$work/rpm/tree/." "%{buildroot}/"

%files
%defattr(-,root,root,-)
/opt/jetto
/usr/bin/jetto
/usr/share/applications/dev.jetto.desktop
/usr/share/icons/hicolor/256x256/apps/dev.jetto.png
EOF
rpm=$out/jetto-$version-1.x86_64.rpm
pack_rpm() {
  rpmbuild -bb --quiet --target x86_64 --define "_topdir $work/rpm/top" "$work/rpm/jetto.spec"
  mv "$work/rpm/top/RPMS/x86_64/jetto-$version-1.x86_64.rpm" "$rpm"
  rpm -qp --qf '[%{FILENAMES} %{FILEDIGESTS}\n]' "$rpm" > "$work/inside-rpm"
  for name in "${programs[@]}"; do
    sum=$(sha256sum "$src/$name" | cut -d' ' -f1)
    grep -Fqx "/opt/jetto/$name $sum" "$work/inside-rpm" || stop "The .rpm has another $name"
  done
}

# ---------- AppImage: the runtime, then a squashfs of the AppDir
pack_image() {
  app=$work/Jetto.AppDir
  fill "$app/usr/lib/jetto"
  install -m 755 "$here/AppRun" "$app/AppRun"
  if $electron; then install -m 644 "$here/portable.sh" "$app/usr/lib/jetto/portable.sh"; fi
  install -m 755 "$here/menu.sh" "$app/usr/lib/jetto/add-to-menu"
  install -m 644 "$src/jetto.png" "$app/dev.jetto.png"
  ln -s dev.jetto.png "$app/.DirIcon"
  entry jetto > "$app/dev.jetto.desktop"
  desktop-file-validate "$app/dev.jetto.desktop"
  stamp "$app"
  # mksquashfs takes its times from SOURCE_DATE_EPOCH, and refuses time options beside it.
  mksquashfs "$app" "$work/image.squashfs" -root-owned -noappend -comp zstd "${squash[@]}" -quiet -no-progress
  unsquashfs -l "$work/image.squashfs" > "$work/inside"
  for name in "${programs[@]}"; do
    grep -qx "squashfs-root/usr/lib/jetto/$name" "$work/inside" || stop "The AppImage has no $name"
  done
  image=$out/Jetto-linux-x64.AppImage
  cat "$runtime" "$work/image.squashfs" > "$image"
  chmod 755 "$image"
  # The image starts right where the runtime ends.
  cmp -s -i "$(stat -c %s "$runtime")":0 "$image" "$work/image.squashfs"
}

if $electron; then
  pack_archive & archive_pid=$!
  pack_image & image_pid=$!
  pack_deb & deb_pid=$!
  pack_rpm & rpm_pid=$!
  failed=0
  for pid in "$archive_pid" "$image_pid" "$deb_pid" "$rpm_pid"; do wait "$pid" || failed=1; done
  if ((failed)); then stop 'A Linux package failed.'; fi
else
  pack_archive
  pack_deb
  pack_rpm
  pack_image
fi

# ---------- sums
(cd "$out" && sha256sum Jetto-linux-x64.AppImage "jetto_${version}_amd64.deb" "$archive" "jetto-$version-1.x86_64.rpm" > SHA256SUMS.txt)
(cd "$out" && sha256sum --check --strict SHA256SUMS.txt)
echo "Depends: $depends"
echo "The .rpm asks for:"
rpm -qp --requires "$rpm"
