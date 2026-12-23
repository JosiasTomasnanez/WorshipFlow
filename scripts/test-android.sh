#!/usr/bin/env bash
# Instala la app en un celular Android simulado y la usa como una persona: toca, gira, bloquea la
# pantalla, sale y vuelve. Necesita apps/android/build/worshipflow.apk, que arma build-apk.sh.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${ANDROID_HOME:?Falta el SDK de Android}"
image="system-images;android-${ANDROID_API:-35};google_apis;x86_64"
tools=$ANDROID_HOME/cmdline-tools/latest/bin
export PATH="$ANDROID_HOME/platform-tools:$PATH"
# Sin esto, el que lo crea y el que lo enciende pueden buscarlo en carpetas distintas.
export ANDROID_AVD_HOME="${ANDROID_AVD_HOME:-$HOME/.android/avd}"
mkdir -p "$ANDROID_AVD_HOME"

yes 2>/dev/null | "$tools/sdkmanager" --install emulator platform-tools "$image" >instalacion.txt 2>&1 || true
echo no | "$tools/avdmanager" --silent create avd --force --name prueba --package "$image" --device pixel_6
# Viene con 6 GB para guardar cosas, y a la máquina de GitHub no siempre le sobran.
config=$ANDROID_AVD_HOME/prueba.avd/config.ini
sed -i '/^disk\.dataPartition\.size/d' "$config"
echo "disk.dataPartition.size=3221225472" >>"$config"

"$ANDROID_HOME/emulator/emulator" -avd prueba -no-window -no-audio -no-boot-anim -no-snapshot \
  -gpu swiftshader_indirect -memory 4096 >emulador.txt 2>&1 &
emulator=$!
finish() {
  local code=$?
  kill "$emulator" 2>/dev/null || true
  if [ "$code" -ne 0 ]; then
    echo "--- instalación"; tail -5 instalacion.txt
    echo "--- celular simulado"; tail -40 emulador.txt
    echo "--- disco"; df -h "$HOME" | tail -1
  fi
}
trap finish EXIT

# Si se cayó no hay nada que esperar.
for _ in $(seq 200); do
  kill -0 "$emulator" || exit 1
  [ "$(timeout 10 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = 1 ] && break
  sleep 3
done
timeout 60 adb wait-for-device

timeout 300 adb install apps/android/build/worshipflow.apk
node apps/android/test/emulator.mjs
