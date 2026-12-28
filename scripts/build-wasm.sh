#!/usr/bin/env bash
# Compila los dos módulos que usa la app y los deja donde Vite los encuentra, junto con los instrumentos, la voz,
# lo que entiende las palabras y lo que separa una canción entera.
set -euo pipefail
cd "$(dirname "$0")/.."

node scripts/build-instruments.mjs
node scripts/build-voice.mjs
node scripts/build-words.mjs
node scripts/build-split.mjs

# Sin las dos últimas, quedan escritas adentro las carpetas de quien lo compiló.
export RUSTFLAGS="-C target-feature=+simd128,+bulk-memory --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}/registry/src=crates --remap-path-prefix=$PWD=."
cargo build --quiet --profile wasm --target wasm32-unknown-unknown -p wf-wasm-engine -p wf-wasm-media

destination=apps/web/src/audio/wasm
mkdir -p "$destination"
for name in engine media; do
  cp "target/wasm32-unknown-unknown/wasm/wf_wasm_$name.wasm" "$destination/$name.wasm"
done
node scripts/licenses.mjs "$destination/licenses.json" wasm32-unknown-unknown wf-wasm-engine wf-wasm-media
# Las del programa para compu, que muestra la misma app.
node scripts/licenses.mjs "$destination/licenses-desk.json" todos wf-desk
du -h "$destination"/*.wasm
