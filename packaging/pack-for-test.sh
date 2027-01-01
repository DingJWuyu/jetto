#!/bin/bash
# Build both sides of a real update in this checkout. Only the two test copies trust the key of this job.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted ]] || exit 1
cd "$(dirname "$0")/.."
export RUSTFLAGS="--remap-path-prefix=$HOME=~ --remap-path-prefix=$GITHUB_WORKSPACE=/workspace"
export SOURCE_DATE_EPOCH
SOURCE_DATE_EPOCH=$(git log -1 --format=%ct)
export JETTO_TEST_KEYS="$RUNNER_TEMP/keys"
node packaging/test-self-update.mjs trust "$JETTO_TEST_KEYS"
if [[ $RUNNER_OS == Linux ]]; then
  curl --proto '=https' --tlsv1.2 -fsSL --retry 3 -o "$RUNNER_TEMP/runtime" \
    https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64
  echo "2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d  $RUNNER_TEMP/runtime" | sha256sum --check --strict
fi

for side in before after; do
  dir="$RUNNER_TEMP/$side"
  mkdir -p "$dir/downloads"
  if [[ $side == after ]]; then node packaging/test-self-update.mjs number; fi
  npm --prefix ui run build
  if [[ $RUNNER_OS == Windows ]]; then
    programs="target/windows-$side"
    mkdir -p target/release
    if [[ -f "$programs/jetto-engine.exe" && -f "$programs/jetto-dictation.exe" ]]; then
      cp "$programs"/*.exe target/release/
    else
      node packaging/windows-rust.mjs
      mkdir -p "$programs"
      cp target/release/jetto-{engine,dictation}.exe "$programs/"
    fi
    node apps/window/build.ts --test --setup
    cp target/release/jetto-dictation.exe target/window-test/
    # One file that belongs only to the old installation must go too.
    if [[ $side == before ]]; then echo test > target/window-test/resources/retired.pak; fi
    node packaging/build.mjs --electron --with target/window-test --try "$RUNNER_TEMP/jetto-trial/Jetto" --runonce
    for file in target/packaging/Jetto-*-setup-try.exe; do
      name=${file##*/}
      mv "$file" "$dir/downloads/${name/-try/}"
    done
    continue
  fi
  if [[ $side == after || ! -f target/release/jetto-engine ]]; then
    cargo build --release --locked -j 4 -p engine
  fi
  # The speech program has no part in the version handshake.
  if [[ ! -f target/release/jetto-dictation ]]; then node packaging/speech.mjs build; fi
  if [[ $RUNNER_OS == macOS ]]; then
    node apps/window/build.ts --unsigned --test
    cp target/release/jetto-dictation target/window-test/
    node packaging/mac/bundle.mjs build --electron --reviewed --applications --with target/window-test --out "$dir/Jetto.app"
    bash packaging/mac/sign.sh "$dir/Jetto.app"
    bash packaging/mac/package.sh "$dir/Jetto.app" "$ARCH" "$dir/downloads" --signed
  else
    version=$(sed -n '/^\[workspace.package\]/,/^$/s/^version = "\(.*\)"/\1/p' Cargo.toml)
    node apps/window/build.ts --test
    python3 -I -B -S packaging/linux/package.py --electron target/window-test target/release/jetto-dictation "$dir/Jetto"
    bash packaging/linux/bundle.sh --electron --fast "$dir/Jetto" "$version" "$RUNNER_TEMP/runtime" "$dir/downloads"
    mv "$dir/downloads/jetto_${version}_amd64.deb" "$dir/downloads/Jetto-linux-x64.deb"
  fi
done
echo "JETTO_TEST_KEYS=$JETTO_TEST_KEYS" >> "$GITHUB_ENV"
