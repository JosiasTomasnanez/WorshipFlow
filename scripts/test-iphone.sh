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
# Con la hora y cuánto trabajo tiene encima: si la Mac no llega, se ve en qué se quedó.
note() { echo "$(date +%T) $* (carga $(sysctl -n vm.loadavg))"; }
note "Usando $DEVICE con iOS $ios ($id)"
# Lo mismo cada cinco minutos, con lo que más trabaja: si se cuelga, dice en qué.
while sleep 300; do
  note "Sigue"
  ps -Aro pcpu,rss,comm | sed -n '2,9p'
  # La app instalada la corre SafariViewService. Si está dando vueltas sin parar, se anota en qué: solo así se sabe.
  stuck=$(ps -Aro pcpu,pid,comm | awk '$1 > 80 && /SafariViewService$/ { print $2; exit }')
  if [ -n "$stuck" ]; then
    note "Safari no para"
    sample "$stuck" 3 -mayDie -file "$OUT/safari.txt" >/dev/null 2>&1 || true
    { sed -n '/^Call graph/,$p' "$OUT/safari.txt" | sed -n '1,110p' | cut -c1-220; } || true
  fi
done &
watch=$!
# Con lo que esté esperando: si queda prendido, GitHub no da la prueba por terminada.
unwatch() { pkill -P "$watch" || true; kill "$watch" 2>/dev/null || true; }
trap unwatch EXIT

# Corta lo que pasa de esos segundos: una Mac recién instalada no trae `timeout`.
limit() { perl -e 'alarm shift; exec @ARGV' "$@"; }

# Un iPhone recién prendido pone a trabajar a cientos de servicios, y desde diciembre de 2026 la Mac de GitHub que trae
# iOS 27 no se recupera más: https://github.com/actions/runner-images/issues/15553. Los que no usamos se apagan antes de
# prenderlo. Solo ahí: en la Mac de alguien, ese iPhone quedaría así para siempre. Y con iOS 26 no hace falta: las dos
# veces que se los apagó, la app instalada quedó en blanco al cerrarla y volver a abrirla. En las ocho anteriores, no.
UNUSED=(
  PosterBoard chronod                                                                   # fondos y widgets
  apsd amsengagementd email.maild newsd calaccessd remindd homed                        # avisos, correo, agenda y casa
  assistantd siriactionsd linkd suggestd intelligenceplatformd intelligenceflowd searchd # Siri y el buscador
  healthd healthappd fitcore nanotimekitcompaniond                                      # salud y reloj
  assetsd photoanalysisd mediaanalysisd                                                 # fotos
)
if [ -n "${GITHUB_ACTIONS:-}" ] && [ "${ios%%.*}" -ge 27 ]; then
  settings="/private/var/tmp/com.apple.CoreSimulator.SimDevice.$id"
  mkdir -p "$settings"
  plutil -create xml1 "$settings/disabled.plist"
  for service in "${UNUSED[@]}"; do
    /usr/libexec/PlistBuddy -c "Add :com.apple.$service bool true" "$settings/disabled.plist"
  done
  note "Sin ${#UNUSED[@]} servicios que no se usan"
fi

# Una canción para cargar, la misma en un solo archivo, y una copia de la app que las elige sola.
node --input-type=module -e '
  import { writeFileSync } from "node:fs";
  import { multitrack, whole } from "./apps/web/e2e/multitrack.ts";
  writeFileSync(process.argv[1], (await multitrack()).buffer);
  writeFileSync(process.argv[2], whole().buffer);' "$OUT/cancion.zip" "$OUT/entera.wav"
cp -R apps/web/dist "$OUT/copia"
cp "$OUT/cancion.zip" "$OUT/entera.wav" "$OUT/cargar-sola.js" "$OUT/copia"
sed 's#</body>#<script src="/cargar-sola.js"></script></body>#' apps/web/dist/index.html >"$OUT/copia/index.html"

# Sin `npx` de por medio: así, al frenarlo, se apaga de verdad.
serve() { exec node node_modules/vite/bin/vite.js preview apps/web --strictPort "$@"; }
serve --port 4173 >"$OUT/servidor.txt" 2>&1 &
server=$!
serve --port 4174 --bypass-lock --outDir "$PWD/$OUT/copia" >"$OUT/servidor-copia.txt" 2>&1 &
copy=$!

finish() {
  unwatch
  kill "$server" "$copy" 2>/dev/null || true
  for result in "$OUT"/*.xcresult; do
    [ -e "$result" ] || continue
    xcrun xcresulttool export attachments --path "$result" --output-path "${result%.xcresult}" || true
  done
}
trap finish EXIT

xcode() {
  xcodebuild "$1" -project "$OUT/Safari.xcodeproj" -scheme Host -derivedDataPath "$OUT/build" "${@:2}"
}
# De todo lo que escribe Xcode interesan el resultado y las mediciones, que empiezan con una barra. A una
# prueba que se cuelga la corta a los diez minutos: si no, se llevaría el tiempo y el registro de todas.
run() {
  xcode test-without-building -destination "platform=iOS Simulator,id=$id" -destination-timeout 300 \
    -test-timeouts-enabled YES -resultBundlePath "$OUT/$1.xcresult" "${@:2}" |
    grep -E "^\| |^Test Case .*(passed|failed)|error:|\*\* TEST"
}

# Prende el iPhone y espera a que termine, hasta un cuarto de hora.
turn_on() {
  xcrun simctl bootstatus "$id" -b &
  local waiting=$!
  for _ in $(seq 90); do
    if ! kill -0 "$waiting" 2>/dev/null; then
      wait "$waiting"
      return
    fi
    sleep 10
  done
  kill "$waiting" 2>/dev/null
  return 1
}

# Primero se compila y después se lo prende. A la vez, con iOS 27, a la Mac de GitHub se le fue más de una
# hora sin empezar a probar: parece que no le alcanza la memoria.
xcode build-for-testing -quiet -destination "generic/platform=iOS Simulator"
note "Compilado"
turn_on || { note "No prende: se prueba otra vez" && limit 120 xcrun simctl shutdown "$id"; turn_on; }
note "Prendido"
# Recién prendido, un iPhone nuevo se pone a ordenar lo suyo, y la Mac queda decenas de veces más cargada de lo que
# puede. Así Safari tarda un minuto en mostrar cualquier página. Se espera a que baje, hasta ocho minutos.
calm=$(($(sysctl -n hw.ncpu) * 6))
for _ in $(seq 48); do
  [ "$(sysctl -n vm.loadavg | awk '{ print int($2) }')" -lt "$calm" ] && break
  sleep 10
done
note "Tranquilo"
# La misma canción, donde quedaría si la hubieran bajado.
folder=$(xcrun simctl get_app_container "$id" com.apple.DocumentsApp groups |
  awk '$1 == "group.com.apple.FileProvider.LocalStorage" { print $2 }')
mkdir -p "$folder/File Provider Storage"
cp "$OUT/cancion.zip" "$folder/File Provider Storage/Firme - Grupo de Prueba - D - 120bpm.zip"
# Aunque falle una parte se prueba el resto: cada corrida cuesta.
failed=0
start=$(date +%s)
run con-servidor -only-testing:SafariTests/Online || failed=1
note "Terminó con servidor"

kill "$server"
wait "$server" 2>/dev/null || true
if curl --silent --output /dev/null http://localhost:4173/; then
  echo "El servidor sigue prendido: la prueba sin internet no serviría." >&2
  exit 1
fi
run sin-servidor -only-testing:SafariTests/Offline || failed=1
# Lo que anotó el iPhone mientras tanto. Muy de vez en cuando la app abre en blanco, con servidor y sin él. La vez que
# quedó anotado, Safari ni llegó a crear la página: se había trabado su propio proceso, y la app no puede hacer nada. Si
# vuelve a pasar, acá se ve si es eso: después de cerrarla no aparece ningún `createWebPage`.
xcrun simctl spawn "$id" log show --last $((($(date +%s) - start) / 60 + 1))m --info --style compact \
  --predicate 'subsystem == "com.apple.WebKit" AND category IN {"ServiceWorker", "Network", "Process", "ProcessSuspension"}' |
  cut -c1-400 | gzip >"$OUT/registro-iphone.gz" || true
[ "$failed" = 0 ] && echo "Pasó todo, también con el servidor apagado."
exit "$failed"
