#!/usr/bin/env bash
# Prueba la app ya compilada (apps/web/dist) en el Safari de un iPhone simulado.
# Necesita una Mac con Xcode. En GitHub corre con `[iphone]` en el mensaje del commit.
#
#   scripts/test-iphone.sh ["iPhone 17"]
set -euo pipefail
cd "$(dirname "$0")/.."

DEVICE=${1:-iPhone 17}
OUT=test-results/iphone
rm -rf "$OUT" && mkdir -p "$OUT"

cp apps/web/e2e/iphone/* "$OUT"
xcodegen generate --quiet --spec "$OUT/project.yml"
# El iOS más nuevo que este Xcode sabe manejar: puede haber otros más nuevos instalados.
sdk=$(xcrun --sdk iphonesimulator --show-sdk-version)
read -r id ios < <(xcrun simctl list devices available -j |
  jq -r --arg name "$DEVICE" --arg sdk "$sdk" '
    def numbers(mark): split(mark) | map(tonumber);
    [.devices | to_entries[]
      # Los que traen algo más después del número son para un solo modelo.
      | (.key | capture("[.]iOS-(?<ios>[0-9-]+)$").ios | numbers("-")) as $ios
      | select($ios <= ($sdk | numbers(".")))
      | .value[] | select(.name == $name) | {$ios, udid}]
    | sort_by(.ios) | last | "\(.udid) \(.ios | join("."))"')
echo "Usando $DEVICE con iOS $ios ($id)"
xcrun simctl boot "$id" 2>/dev/null || true

# Sin `npx` de por medio: así, al frenarlo, se apaga de verdad.
node node_modules/vite/bin/vite.js preview apps/web --port 4173 --strictPort >"$OUT/servidor.txt" 2>&1 &
server=$!

finish() {
  kill "$server" 2>/dev/null || true
  for result in "$OUT"/*.xcresult; do
    [ -e "$result" ] || continue
    xcrun xcresulttool export attachments --path "$result" --output-path "${result%.xcresult}" || true
  done
}
trap finish EXIT

xcode() {
  xcodebuild "$1" -project "$OUT/Safari.xcodeproj" -scheme Host \
    -destination "platform=iOS Simulator,id=$id" -derivedDataPath "$OUT/build" "${@:2}"
}
# De todo lo que escribe Xcode interesan el resultado y las mediciones, que empiezan con una barra.
run() {
  xcode test-without-building -resultBundlePath "$OUT/$1.xcresult" "${@:2}" |
    grep -E "^\| |^Test Case .*(passed|failed)|error:|\*\* TEST"
}

xcode build-for-testing -quiet
xcrun simctl bootstatus "$id" -b >/dev/null
# Aunque falle una parte se prueba el resto: cada corrida cuesta.
failed=0
start=$(date +%s)
run con-servidor -only-testing:SafariTests/Online || failed=1

kill "$server"
wait "$server" 2>/dev/null || true
if curl --silent --output /dev/null http://localhost:4173/; then
  echo "El servidor sigue prendido: la prueba sin internet no serviría." >&2
  exit 1
fi
run sin-servidor -only-testing:SafariTests/Offline || failed=1
# Lo que anotó el iPhone mientras tanto. Safari, muy de vez en cuando, abre la app en blanco: ya pasó con
# servidor y sin él, y esto es la única pista de la causa.
xcrun simctl spawn "$id" log show --last $((($(date +%s) - start) / 60 + 1))m --info --style compact \
  --predicate 'subsystem == "com.apple.WebKit" AND category IN {"ServiceWorker", "Network", "Process", "ProcessSuspension"}' |
  cut -c1-400 | gzip >"$OUT/registro-iphone.gz" || true
[ "$failed" = 0 ] && echo "Pasó todo, también con el servidor apagado."
exit "$failed"
