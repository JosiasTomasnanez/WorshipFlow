#!/usr/bin/env bash
# Compila los dos módulos que usa la app y los deja donde Vite los encuentra.
set -euo pipefail
cd "$(dirname "$0")/.."

export RUSTFLAGS="-C target-feature=+simd128,+bulk-memory"
cargo build --quiet --profile wasm --target wasm32-unknown-unknown -p wf-wasm-engine -p wf-wasm-media

destination=apps/web/src/audio/wasm
mkdir -p "$destination"
for name in engine media; do
  cp "target/wasm32-unknown-unknown/wasm/wf_wasm_$name.wasm" "$destination/$name.wasm"
done
du -h "$destination"/*.wasm
