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
| `crates/wf-demo`     | Himno de ejemplo: genera sus 16 pistas                     |
| `crates/wf-wasm`     | El motor y el lector, compilados para el navegador         |
| `apps/web/src`       | `audio/` puente con el motor, `check/` prueba del equipo, `live/` modo pianista |
| `apps/web/maqueta`   | El modo pianista como página suelta, para mostrar          |
| `vendor/libretracks` | Análisis de tempo y tono, reglas de salto, letra y acordes |

## Comandos

```bash
cargo test --workspace      # motor y piezas de LibreTracks; necesita ffmpeg
cargo clippy -p <crate> --all-targets
cargo fmt -p <crate>        # nunca `cargo fmt --all`: tocaría vendor/
npm run wasm                # compila los módulos; hace falta antes de `npm test` y `npm run dev`
npm test                    # interfaz y charts
npm run build && npm run test:e2e -- --trace off   # en un navegador, con sonido y sin internet
npm run lint                # `npm run format` corrige lo que se puede
npm run check:repo && npm run check:vendor
```

## Convenciones

- Identificadores en inglés, también los nombres de pruebas en Rust. Comentarios, documentos,
  commits y descripciones de las pruebas web en español.
- Los textos de la app van en español rioplatense, sin tecnicismos: la usa alguien mientras toca.
- Los comentarios explican por qué, no qué.
- Con `[iphone]` en el mensaje, GitHub también prueba el commit en el Safari de un iPhone simulado.
  Con el repositorio privado gasta diez veces más minutos: usarlo solo cuando haga falta.

## Pantallas

- **El color dice en qué parte de la canción estamos.** `data-tone` tiñe todo, y `useTone` la página
  entera; no se usan colores sueltos.
- El modo en vivo entra entero sin deslizar: probarlo en 360×560 (celu chico con la barra del
  navegador), 360×640, 844×390, 1024×768 y 1366×768.
- Un botón que se usa tocando responde al apoyar el dedo (`ui/press.ts`), salvo el que enciende el
  audio: ese tiene que esperar al clic.
- La app nunca se recarga ni se actualiza sola mientras está abierta.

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
