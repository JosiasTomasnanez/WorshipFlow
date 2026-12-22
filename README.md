# WorshipFlow

Pistas, click, pad y letra en vivo para la iglesia. Se abre en el navegador de cualquier equipo, se instala como una app y sigue funcionando sin internet.

> Basado en [LibreTracks](https://github.com/otonielpv/LibreTracks), de Otoniel Pérez Velarde.
> *Based on LibreTracks by Otoniel Pérez Velarde.*

**Estado:** Etapa 0, cimientos. Ya toca 16 pistas a la vez, salta de una parte a otra y funciona sin internet, pero solo con un himno de ejemplo. Lo que viene está en la [hoja de ruta](./docs/hoja-de-ruta.md).

## Qué va a hacer

- Reproducir los multitracks de una canción, todos exactamente juntos.
- Elegir qué instrumento sale por la izquierda y cuál por la derecha.
- Click, voz guía y pad en los 12 tonos.
- Repetir un coro o saltar al puente en vivo, justo en el compás.
- Una pantalla para cada persona: pianista, director, operador y músicos.
- Bajar el repertorio y tocarlo entero sin internet.

## Las canciones no están acá

Este repositorio tiene solo el programa. Los audios y las letras de las canciones son de sus autores y nunca se publican: un control automático rechaza cualquier archivo de audio o clave.

## Para programar

Hace falta Node 22.19 o más nuevo y [Rust](https://rustup.rs). La versión de Rust se instala sola la primera vez.

```sh
npm install
```

| Comando | Qué hace |
|---|---|
| `cargo test --workspace` | Pruebas del motor de audio y de las piezas de LibreTracks |
| `npm run wasm` | Compila el motor para el navegador. Va antes que los dos que siguen |
| `npm run dev` | Abre la app en `localhost:5173` |
| `npm test` | Pruebas de la parte web |
| `npm run build` | Compila la app para publicarla |
| `npm run test:e2e -- --trace off` | Prueba lo compilado en un navegador de verdad: sonido, saltos y modo sin internet |
| `scripts/test-iphone.sh` | Prueba lo compilado en el Safari de un iPhone simulado. Necesita una Mac con Xcode |
| `npm run check:repo` | Revisa que no haya audio ni claves |

Cada cambio se prueba solo en GitHub. Cómo se publica está en [docs/publicar.md](./docs/publicar.md).

## Licencia

[AGPL-3.0-or-later](./LICENSE). Los créditos completos están en [NOTICE.md](./NOTICE.md).
