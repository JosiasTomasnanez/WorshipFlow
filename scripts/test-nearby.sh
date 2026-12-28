#!/usr/bin/env bash
# Entrar a la banda con el código solo, en una red de verdad: dos equipos, y las demás direcciones vacías. Lo que se le manda
# a una donde no hay nadie, el sistema lo guarda unos segundos; preguntándole a este mismo equipo, eso no se ve. El que
# dirige llega un rato después de la primera pregunta, como un celular con el wifi dormido.
#
# Necesita Linux y permiso para armar redes. La red es aparte, y se borra al terminar.
set -euo pipefail

if [ "${1:-}" != "en la red" ]; then
  cd "$(dirname "$0")/.."
  folder=$(mktemp -d)
  trap 'rm -rf "$folder"' EXIT
  javac --release 11 -d "$folder" \
    apps/android/src/app/worshipflow/{Band,Nearby}.java apps/android/test/Around.java
  desk=$(cargo test -p wf-desk --no-run --message-format=json |
    grep -o '"executable":"[^"]*/worshipflow-[^"]*"' | cut -d'"' -f4)
  root=()
  [ "$(id -u)" = 0 ] || root=(sudo)
  "${root[@]}" bash "scripts/$(basename "$0")" "en la red" "$folder" "$desk" "$(command -v java)"
  exit
fi

folder=$2 desk=$3 java=$4
one="wf-uno-$$" two="wf-dos-$$" leader=
finish() {
  [ -z "$leader" ] || kill "$leader" 2>/dev/null || true
  ip netns del "$one" 2>/dev/null || true
  ip netns del "$two" 2>/dev/null || true
}
trap finish EXIT
ip netns add "$one"
ip netns add "$two"
ip link add wfa netns "$one" type veth peer name wfb netns "$two"
ip -n "$one" addr add 10.77.0.10/24 brd + dev wfa
ip -n "$two" addr add 10.77.0.20/24 brd + dev wfb
ip -n "$one" link set wfa up
ip -n "$two" link set wfb up

# Cada vez con direcciones que el sistema todavía no buscó.
try() {
  local name=$1
  shift
  ip -n "$one" neigh flush dev wfa
  (sleep 0.35 && exec ip netns exec "$two" "$java" -cp "$folder" app.worshipflow.Around lead) &
  leader=$!
  ip netns exec "$one" "$@" || { echo "MAL: $name no encontró al que dirige" >&2; exit 1; }
  kill "$leader"
  wait "$leader" 2>/dev/null || true
  leader=
  echo "bien: $name"
}
try "Android" "$java" -cp "$folder" app.worshipflow.Around find 10.77.0.20:7070
try "la compu" "$desk" --ignored --exact nearby::tests::finds_who_leads_in_a_whole_network
