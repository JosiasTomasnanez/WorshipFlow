#!/usr/bin/env bash
# Firma lo que dejó build-apk.sh. Queda en apps/android/build/worshipflow.apk.
#
# Android instala una versión sobre la otra, y conserva las canciones, solo si las dos llevan la misma
# firma. La clave va en ANDROID_KEY, como texto (docs/publicar.md). Sin ella se firma con una de descarte:
# alcanza para probar, pero para poner otra hay que desinstalar.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${ANDROID_HOME:?Falta el SDK de Android}"
build=$PWD/apps/android/build
# La clave entera es el secreto: una contraseña guardada al lado no agrega nada.
password=worshipflow

key=$(mktemp)
trap 'rm -f "$key"' EXIT
if [ -n "${ANDROID_KEY:-}" ]; then
  base64 -d <<<"$ANDROID_KEY" >"$key"
else
  rm "$key"
  keytool -genkeypair -keystore "$key" -storetype PKCS12 -storepass $password -alias worshipflow \
    -keyalg RSA -keysize 3072 -validity 20000 -dname CN=WorshipFlow 2>/dev/null
fi
"$ANDROID_HOME/build-tools/36.0.0/apksigner" sign --ks "$key" --ks-pass pass:$password \
  --out "$build/worshipflow.apk" "$build/unsigned.apk"
du -h "$build/worshipflow.apk"
