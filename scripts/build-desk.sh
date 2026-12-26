#!/usr/bin/env bash
# Arma el programa para esta compu: un solo archivo, con la app adentro. Queda en `target/desk`. Antes hace falta
# `npm run wasm`. En Windows corre con el Bash que trae Git.
set -euo pipefail
cd "$(dirname "$0")/.."

out=target/desk
page=$PWD/$out/page
rm -rf "$out"
mkdir -p "$page"

root=$PWD
registry=${CARGO_HOME:-$HOME/.cargo}/registry/src
flags=
case "$(uname -s)" in
MINGW* | MSYS*)
  page=$(cygpath -m "$page")
  root=$(cygpath -w "$root")
  registry=$(cygpath -w "$registry")
  # Para que no pida instalar nada más.
  flags="-C target-feature=+crt-static"
  ;;
esac
npx vite build apps/web --mode desk --outDir "$page" --emptyOutDir --logLevel warn

export WF_PAGE=$page
# Sin las dos últimas, quedan escritas adentro las carpetas de quien lo compiló.
export RUSTFLAGS="$flags --remap-path-prefix=$registry=crates --remap-path-prefix=$root=."

build() { cargo build --quiet --release -p wf-desk "$@"; }
case "$(uname -s)" in
MINGW* | MSYS*)
  build
  cp target/release/worshipflow.exe "$out/WorshipFlow.exe"
  ;;
Darwin)
  # El mismo para las Mac nuevas y las de antes.
  for kind in aarch64 x86_64; do
    rustup target add "$kind-apple-darwin"
    build --target "$kind-apple-darwin"
  done
  app=$out/WorshipFlow.app/Contents
  mkdir -p "$app/MacOS" "$app/Resources"
  lipo -create target/{aarch64,x86_64}-apple-darwin/release/worshipflow -output "$app/MacOS/worshipflow"
  cp crates/wf-desk/icon.icns "$app/Resources/"
  sed "s/VERSION/$(git log -1 --format=%cd --date=format:%Y.%-m.%-d)/" crates/wf-desk/Info.plist >"$app/Info.plist"
  # Sin una cuenta paga de Apple la firma no dice de quién es, pero las Mac nuevas no abren nada sin firmar.
  codesign --force --sign - "$out/WorshipFlow.app"
  (cd "$out" && ditto -c -k --keepParent WorshipFlow.app WorshipFlow-mac.zip)
  ;;
*)
  build
  cp target/release/worshipflow "$out/worshipflow"
  tar -czf "$out/worshipflow-linux.tar.gz" -C "$out" worshipflow
  ;;
esac
rm -rf "$page"
du -h "$out"/*
