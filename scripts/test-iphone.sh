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
id=$(xcrun simctl list devices available -j |
  jq -r --arg name "$DEVICE" '[.devices | to_entries | sort_by(.key)[] | select(.key | contains("iOS")) | .value[] | select(.name == $name)] | last | .udid')
echo "Hay: $(ls /Applications | grep Xcode | tr '\n' ' ') $(xcrun simctl list runtimes | grep -o '^iOS [0-9.]*' | tr '\n' ' ')"
echo "Usando $DEVICE ($id)"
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
run con-servidor -only-testing:SafariTests/Online || failed=1

kill "$server"
wait "$server" 2>/dev/null || true
if curl --silent --output /dev/null http://localhost:4173/; then
  echo "El servidor sigue prendido: la prueba sin internet no serviría." >&2
  exit 1
fi
run sin-servidor -only-testing:SafariTests/Offline | tee "$OUT/sin-servidor.txt" || failed=1
# Si alguna vez no abrió, lo que anotó el iPhone desde un rato antes: es la única pista de la causa.
missed=$(sed -n 's/^| No abrió: //p' "$OUT/sin-servidor.txt" | head -1)
if [ -n "$missed" ]; then
  xcrun simctl spawn "$id" log show --last $((($(date +%s) - missed) / 60 + 2))m --info --style compact \
    --predicate 'subsystem == "com.apple.WebKit" OR ((process == "runningboardd" OR process == "SpringBoard") AND (eventMessage CONTAINS "WebKit" OR eventMessage CONTAINS "SafariViewService" OR eventMessage CONTAINS "webapp"))' |
    cut -c1-400 | gzip >"$OUT/registro-iphone.gz" || true
fi
[ "$failed" = 0 ] && echo "Pasó todo, también con el servidor apagado."
exit "$failed"
