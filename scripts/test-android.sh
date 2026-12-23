#!/usr/bin/env bash
# Instala la app en un celular Android simulado y la usa como una persona: toca, gira, bloquea la
# pantalla, sale y vuelve. Necesita apps/android/build/worshipflow.apk, que arma build-apk.sh.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${ANDROID_HOME:?Falta el SDK de Android}"
image="system-images;android-${ANDROID_API:-35};google_apis;x86_64"
tools=$ANDROID_HOME/cmdline-tools/latest/bin
export PATH="$ANDROID_HOME/platform-tools:$PATH"

yes 2>/dev/null | "$tools/sdkmanager" --install emulator platform-tools "$image" >/dev/null || true
echo no | "$tools/avdmanager" --silent create avd --force --name prueba --package "$image" --device pixel_6

"$ANDROID_HOME/emulator/emulator" -avd prueba -no-window -no-audio -no-boot-anim -no-snapshot \
  -gpu swiftshader_indirect -memory 4096 >emulador.txt 2>&1 &
emulator=$!
trap 'kill $emulator 2>/dev/null || true' EXIT
timeout 600 adb wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'

timeout 300 adb install apps/android/build/worshipflow.apk
node apps/android/test/emulator.mjs
