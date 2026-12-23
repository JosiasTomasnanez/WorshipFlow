#!/usr/bin/env bash
# Arma la app de Android con las herramientas del SDK, sin Gradle: es un navegador con la app web
# adentro. Queda en apps/android/build/worshipflow.apk.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${ANDROID_HOME:?Falta el SDK de Android}"
platform="$ANDROID_HOME/platforms/android-36/android.jar"
tools="$ANDROID_HOME/build-tools/36.0.0"

app=apps/android
build=$app/build
rm -rf "$build"
mkdir -p "$build"/{assets,generated,classes}

npx vite build apps/web --mode android --outDir "$PWD/$build/assets" --logLevel warn
# Es para servidores web.
rm -f "$build/assets/_headers"

"$tools/aapt2" compile --dir $app/res -o "$build/resources.zip"
"$tools/aapt2" link "$build/resources.zip" -o "$build/unsigned.apk" \
  -I "$platform" --manifest $app/AndroidManifest.xml -A "$build/assets" --java "$build/generated" \
  --min-sdk-version 26 --target-sdk-version 35 \
  --version-code "$(git rev-list --count HEAD)" --version-name "$(git log -1 --format=%cs)"

find $app/src "$build/generated" -name '*.java' -print0 |
  xargs -0 javac --release 11 -Xlint:all,-options,-deprecation -Werror -cp "$platform" -d "$build/classes"
find "$build/classes" -name '*.class' -print0 |
  xargs -0 "$tools/d8" --release --min-api 26 --lib "$platform" --output "$build"
zip -qj "$build/unsigned.apk" "$build/classes.dex"
"$tools/zipalign" -f -P 16 4 "$build/unsigned.apk" "$build/aligned.apk"

# Sin una clave propia, cada instalador lleva una distinta y para poner uno nuevo hay que desinstalar
# el anterior. Alcanza para probar.
key=${ANDROID_KEY_FILE:-$build/prueba.keystore}
export ANDROID_KEY_PASSWORD=${ANDROID_KEY_PASSWORD:-de-prueba}
[ -f "$key" ] || keytool -genkeypair -keystore "$key" -storepass:env ANDROID_KEY_PASSWORD \
  -alias worshipflow -keyalg RSA -keysize 3072 -validity 10000 -dname CN=WorshipFlow 2>/dev/null
"$tools/apksigner" sign --ks "$key" --ks-pass env:ANDROID_KEY_PASSWORD \
  --out "$build/worshipflow.apk" "$build/aligned.apk"
du -h "$build/worshipflow.apk"
