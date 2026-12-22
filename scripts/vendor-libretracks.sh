#!/usr/bin/env bash
# Copia fija de las piezas de LibreTracks que usa WorshipFlow.
#
#   scripts/vendor-libretracks.sh                baja el commit fijado y copia las piezas
#   scripts/vendor-libretracks.sh <clon-local>   usa un clon que ya esté en el disco
#   scripts/vendor-libretracks.sh --check        verifica que nadie haya tocado la copia
#
# La copia respeta las rutas del original y no se edita a mano: así se puede
# comparar con una versión nueva sin arrastrar cambios nuestros. Para actualizar,
# cambiar COMMIT, correr el script y pasar todas las pruebas.
set -euo pipefail

COMMIT=b1205d782a45b26d1421843c407a0ad3f994d39f
REPO=https://github.com/otonielpv/LibreTracks.git

ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
DEST=$ROOT/vendor/libretracks

PATHS=(
  LICENSE
  LICENSE-EXCEPTIONS.md
  crates/libretracks-core
  crates/libretracks-analysis
  crates/libretracks-audio
  packages/shared/src/charts
  packages/shared/src/models.ts
  packages/shared/src/timelineMath.ts
  packages/shared/src/gridMode.ts
  packages/shared/src/faderScale.ts
  packages/shared/src/fixtures/trackEqReference.json
  packages/shared/src/fixtures/drumLoopsReference.json
  # Datos que leen las pruebas de arriba. Sus letras son inventadas o de dominio público.
  crates/libretracks-pco/tests/fixtures/arrangement_amazing_grace.json
  crates/libretracks-pco/tests/fixtures/arrangement_canta_mi_alma.json
  crates/libretracks-pco/tests/fixtures/arrangement_holy_lyrics_only.json
  crates/libretracks-pco/tests/fixtures/arrangement_holy_with_chords.json
  crates/libretracks-pco/tests/fixtures/arrangement_prueba_uno.json
  crates/libretracks-pco/tests/fixtures/arrangement_rich_chart.json
  crates/libretracks-pco/tests/fixtures/arrangement_test_song_two.json
  crates/libretracks-pco/tests/fixtures/arrangement_test_song_two_acoustic.json
  crates/libretracks-pco/tests/fixtures/plan_items.json
)

list_files() {
  (cd "$DEST" && find . -type f ! -name SHA256SUMS ! -name VERSION | LC_ALL=C sort)
}

check() {
  cd "$DEST"
  sha256sum --check --quiet SHA256SUMS
  # También avisa si alguien agregó archivos que no están en el original.
  if ! diff <(sed -E 's/^[0-9a-f]+ [ *]//' SHA256SUMS | LC_ALL=C sort) <(list_files); then
    echo "vendor/libretracks no coincide con la copia original" >&2
    exit 1
  fi
  echo "vendor/libretracks: intacto ($(wc -l < SHA256SUMS) archivos)"
}

if [[ "${1:-}" == "--check" ]]; then
  check
  exit
fi

if [[ -n "${1:-}" ]]; then
  SOURCE=$(cd "$1" && pwd)
else
  SOURCE=$(mktemp -d)
  trap 'rm -rf "$SOURCE"' EXIT
  git -C "$SOURCE" init --quiet
  git -C "$SOURCE" remote add origin "$REPO"
  git -C "$SOURCE" fetch --quiet --depth 1 --filter=blob:none origin "$COMMIT"
fi

STAGING=$(mktemp -d)
git -C "$SOURCE" archive "$COMMIT" "${PATHS[@]}" | tar -x -C "$STAGING"

rm -rf "$DEST"
mkdir -p "$(dirname "$DEST")"
mv "$STAGING" "$DEST"
chmod 755 "$DEST"

{
  echo "LibreTracks, de Otoniel Pérez Velarde"
  echo "origen: https://github.com/otonielpv/LibreTracks"
  echo "commit: $COMMIT"
  echo "fecha:  $(git -C "$SOURCE" show -s --format=%cs "$COMMIT")"
} > "$DEST/VERSION"

list_files | (cd "$DEST" && xargs -d '\n' sha256sum) > "$DEST/SHA256SUMS"
check
