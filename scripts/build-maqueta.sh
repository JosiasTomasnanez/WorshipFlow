#!/usr/bin/env bash
# Arma la maqueta del modo pianista en apps/web/dist-maqueta: una página suelta, con sonido, que
# anda sin instalar nada. El audio se genera acá y nunca se guarda en el repositorio.
set -euo pipefail
cd "$(dirname "$0")/.."

npm run --silent wasm
npx vite build --config apps/web/maqueta/vite.config.ts --logLevel warn

stems=$(mktemp -d)
trap 'rm -rf "$stems"' EXIT
cargo run --quiet --release -p wf-demo --example render -- "$stems"

out=apps/web/dist-maqueta/audio
mkdir -p "$out"

# mix <archivo> <canales> <calidad> <instrumento>...
mix() {
  local name=$1 channels=$2 quality=$3 inputs=() count=0
  shift 3
  for stem in "$@"; do
    inputs+=(-i "$(echo "$stems"/*-"$stem".flac)")
    count=$((count + 1))
  done
  ffmpeg -loglevel error -y "${inputs[@]}" \
    -filter_complex "amix=inputs=$count:normalize=0" \
    -ac "$channels" -c:a libmp3lame -q:a "$quality" "$out/$name.mp3"
}

mix drums 2 6 kick snare hats shaker cymbals
mix bass 1 6 bass
mix guitar 2 6 acoustic electric
mix keys 2 6 piano rhodes organ bells
mix strings 2 6 strings pad
mix voices 2 6 choir

du -sh apps/web/dist-maqueta "$out"
