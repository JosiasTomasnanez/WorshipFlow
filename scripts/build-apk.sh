#!/usr/bin/env bash
# Arma la app de Android con las herramientas del SDK, sin Gradle: es un navegador con la app web
# adentro. Falta firmarla, que va aparte: así la clave no la ve nada de lo que se usa para armarla.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${ANDROID_HOME:?Falta el SDK de Android}"
platform="$ANDROID_HOME/platforms/android-36/android.jar"
tools="$ANDROID_HOME/build-tools/36.0.0"

app=apps/android
build=$app/build
rm -rf "$build"
mkdir -p "$build"/{assets,generated,classes}

# Android no deja poner una versión con un número más bajo que la instalada. La hora del cambio siempre sube.
version=$(($(git log -1 --format=%ct) / 60))

npx vite build apps/web --mode android --outDir "$PWD/$build/assets" --logLevel warn
# Es para servidores web.
rm -f "$build/assets/_headers"

"$tools/aapt2" compile --dir $app/res -o "$build/resources.zip"
"$tools/aapt2" link "$build/resources.zip" -o "$build/loose.apk" \
  -I "$platform" --manifest $app/AndroidManifest.xml -A "$build/assets" --java "$build/generated" \
  --min-sdk-version 26 --target-sdk-version 35 \
  --version-code "$version" --version-name "$(git log -1 --format=%cs)"

find $app/src "$build/generated" -name '*.java' -print0 |
  xargs -0 javac --release 11 -Xlint:all,-options,-deprecation -Werror -cp "$platform" -d "$build/classes"
find "$build/classes" -name '*.class' -print0 |
  xargs -0 "$tools/d8" --release --min-api 26 --lib "$platform" --output "$build"
zip -qj "$build/loose.apk" "$build/classes.dex"
"$tools/zipalign" -f -P 16 4 "$build/loose.apk" "$build/unsigned.apk"
