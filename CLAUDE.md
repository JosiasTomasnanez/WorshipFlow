# WorshipFlow

Reproductor de pistas para tocar en vivo en una iglesia: app web instalable que funciona sin
internet. El rumbo y las etapas están en `docs/hoja-de-ruta.md`.

## Reglas que no se negocian

- **Nada de canciones en el repositorio.** Ni audio, ni letras, ni claves: es público.
  `npm run check:repo` lo controla. La única excepción es el himno de ejemplo, de dominio público.
- **Nada personal.** No nombrar a la iglesia, a su gente ni a sus equipos en archivos ni commits.
- **`vendor/` no se edita.** Es una copia fija de LibreTracks. Se actualiza con
  `scripts/vendor-libretracks.sh` y se verifica con `npm run check:vendor`.
- **Se mantiene la atribución a LibreTracks** (README, `NOTICE.md` y pantalla "Acerca de"): la pide
  su licencia.

## Estructura

| Carpeta              | Qué hay                                                    |
| -------------------- | ---------------------------------------------------------- |
| `crates/wf-decode`   | Lee pistas por partes y salta a la muestra exacta          |
| `crates/wf-encode`   | Guarda pistas en FLAC con índice completo                  |
| `crates/wf-engine`   | Reloj, saltos, mezcla y click. Corre en el hilo de audio   |
| `crates/wf-feeder`   | Mantiene llenos los buffers del motor, desde otro hilo     |
| `vendor/libretracks` | Análisis de tempo y tono, reglas de salto, letra y acordes |

## Comandos

```bash
cargo test --workspace      # motor y piezas de LibreTracks; necesita ffmpeg
cargo clippy -p <crate> --all-targets
cargo fmt -p <crate>        # nunca `cargo fmt --all`: tocaría vendor/
npm run wasm                # compila los módulos; hace falta antes de `npm test` y `npm run dev`
npm test                    # interfaz y charts
npm run lint                # `npm run format` corrige lo que se puede
npm run check:repo && npm run check:vendor
```

## Convenciones

- Identificadores y nombres de pruebas en inglés; comentarios, documentos y commits en español.
- Los textos de la app van en español rioplatense, sin tecnicismos: la usa alguien mientras toca.
- Los comentarios explican por qué, no qué.

## Audio

- **La muestra N es siempre la misma**, se llegue tocando o saltando. Toda prueba de saltos incluye
  volver hacia atrás: el lector de FLAC de Symphonia pierde bloques ahí, por eso existe `flac.rs`.
- **Nada desplaza una pista.** Lo dañado o lo que falta suena como silencio del mismo largo.
- **`Engine::process` no reserva memoria, no espera y no puede fallar.** En el navegador tiene 3
  milisegundos; si entra en pánico, la banda se queda sin pistas. Lo controla `tests/abuse.rs`.
- **Nunca se corta la música para saltar.** Si el destino no está listo, se espera al compás
  siguiente.
- Los archivos de prueba se generan en el momento, con código o con ffmpeg.
- Para medir velocidad: `cargo run --release -p wf-encode --example speed`.
