# WorshipFlow

Pistas, click, pad y letra en vivo para la iglesia. Se abre en el navegador de cualquier equipo, se instala como una app y sigue funcionando sin internet.

**Estado:** ya se cargan canciones propias, se arman repertorios y se tocan sin internet. Falta probarla en más equipos y con más canciones reales antes de confiarle una reunión.

## Qué hace

- Carga una canción desde un ZIP, una carpeta o sus archivos sueltos, o muchas de una sola vez, también desde una carpeta de Google Drive que comparten todos los equipos, y reconoce sola los instrumentos, el tempo, el compás, el tono y las partes. Si trae voz guía, la escucha y les pone el nombre. Todo se puede corregir.
- Si no están las pistas, alcanza con la letra y los acordes: los pegás como vengan y la toca una banda de instrumentos grabados, con batería, bajo, guitarras, piano, órgano y cuerdas. Cada parte puede ir más suave o con todo.
- Si la canción vino en un solo archivo, la separa en voz, batería, bajo y lo demás, sin subirla a ningún lado. No suena como las pistas de estudio, pero sirve para acompañar.
- Arma medleys: partes de dos o más canciones unidas en una sola, en el mismo tono y al mismo tempo, que después se toca como cualquier otra.
- Reproduce los multitracks de una canción, todos exactamente juntos.
- Salta a cualquier parte, repite un coro o baja la banda en vivo, justo en el compás. Al empezar por el medio, la banda puede ir subiendo mientras se cuenta.
- Antes de empezar se elige qué partes van, en qué orden y cuántas veces, y los cortes se pueden hacer a mano, con el nombre y el color que quieran. Una parte puede terminar unos golpes antes. Una canción puede tener varios órdenes, cada uno con su nombre.
- En cada parte un instrumento puede callarse, bajar o subir solo, de una o de a poco, y el pad entrar o irse.
- Letra y acordes que acompañan, en la misma pantalla desde la que se maneja todo. Se pegan de cualquier lado.
- Consola con volumen, silencio y solo; cada canal sale por la izquierda, por la derecha o por los dos lados. Con una consola conectada por USB a una compu, cada instrumento puede salir por su propio canal.
- Una voz anuncia un compás antes la parte que viene y cuenta: «Coro, dos, tres, cuatro». Dice la que viene de verdad, también si se salta, se repite o se cambió el orden. En una parte puede nombrarla sin contar, o callarse. Se puede grabar con la voz de alguien del equipo.
- Se maneja también con un pedal, con el teclado o con un teclado MIDI, y se elige qué hace cada uno.
- Para ensayar en casa: cada uno saca de la pista lo que toca, y la pone más lenta, sin cambiar cómo suena cuando tocan.
- Antes de empezar dice si está todo: las canciones enteras, la batería, el volumen y qué sale por cada lado.
- Click con once sonidos, o el que quieran cargar, y con los acentos y la cuenta previa que se elijan. Pad en los 12 tonos, con siete sonidos: cada canción se acuerda del suyo.
- Lleva la canción a otro tono o a otro tempo, con los acordes y el pad, para siempre o solo para una fecha.
- Arma el repertorio de cada fecha y lo toca de corrido: cada canción espera, sigue sola o entra con un fundido, y se puede pasar a cualquiera en el momento.
- Pasa canciones y repertorios a otro equipo tal como quedaron armados: por el wifi, sin internet, o en un archivo.
- Guarda una copia de todo, por si se rompe el equipo. La primera vez va entera, y después solo lo nuevo.
- Momentos sin apuro: repetir la parte con el pad de un toque, o partes de click o de pad que duran hasta que se las suelta.
- En Android también se puede instalar como APK, y ahí sigue sonando con otra app adelante.
- Para Windows, Mac y Linux hay un programa que es un solo archivo: se abre y listo, sin instalar nada.
- Desde esa app o desde ese programa se comparte la pantalla con toda la banda por el wifi, sin internet: cada uno ve en su celu la letra, los acordes o los dos, y la parte que viene. Con la app se entra escribiendo un número; sin ella, con la cámara y sin instalar nada. El director puede manejar la música desde el suyo, y quien está en el sonido, la mezcla.
- En cada parte se le puede indicar algo a la banda («Suave», «Entra la batería»), y cada músico se anota lo suyo.
- Trae un afinador, y deja todas las canciones parejas de volumen aunque se hayan grabado distinto.
- Un segundo equipo puede quedar de respaldo: sigue en silencio al que dirige y, si ese falla, con un toque entra en el compás que viene.
- Le avisa por MIDI a otro programa qué letra va y qué parte empieza, así el que proyecta y el de las luces pasan solos. También manda el tempo, para los efectos que lo siguen.
- Con una consola por USB manda además código de tiempo (SMPTE), para luces programadas al segundo.
- En una tele o en un proyector muestra la letra sola, en grande, para la gente o para los coristas. Pasa sola, con la canción.

## Qué va a hacer

- Biblioteca en la nube: lo que se arma en un equipo aparece en los demás, y se baja para tocar sin internet.
- La banda conectada también cuando dirige un iPhone.

Las etapas están en la [hoja de ruta](./docs/hoja-de-ruta.md), y qué tiene y qué falta al lado de la app de Secuencias, en la [comparación](./docs/comparacion.md).

## Las canciones no están acá

Este repositorio tiene solo el programa. Los audios y las letras de las canciones son de sus autores y nunca se publican: un control automático rechaza cualquier archivo de audio o clave.

## Para programar

Hace falta Node 22.19 o más nuevo y [Rust](https://rustup.rs). La versión de Rust se instala sola la primera vez. Las pruebas de la banda conectada usan además Java 17 o más nuevo.

```sh
npm install
```

| Comando | Qué hace |
|---|---|
| `cargo test --workspace` | Pruebas del motor de audio y de lo que escucha las canciones |
| `npm run wasm` | Compila el motor para el navegador. Va antes que los dos que siguen |
| `npm run dev` | Abre la app en `localhost:5173` |
| `npm test` | Pruebas de la parte web |
| `npm run build` | Compila la app para publicarla |
| `npm run test:e2e -- --trace off` | Prueba lo compilado en un navegador de verdad: sonido, saltos y modo sin internet |
| `scripts/test-iphone.sh` | Prueba lo compilado en el Safari de un iPhone simulado. Necesita una Mac con Xcode |
| `scripts/build-apk.sh` | Arma el APK de Android, y `scripts/sign-apk.sh` lo firma. Necesitan el SDK de Android; `scripts/test-android.sh` lo prueba en un emulador |
| `scripts/build-desk.sh` | Arma el programa para la compu donde se corre: Windows, Mac o Linux. Queda en `target/desk` |
| `npm run check:repo` | Revisa que no haya audio ni claves |

Cada cambio se prueba solo en GitHub. Cómo se publica está en [docs/publicar.md](./docs/publicar.md).

## Licencia

[AGPL-3.0-or-later](./LICENSE). Los créditos completos están en [NOTICE.md](./NOTICE.md).

Las primeras versiones usaban piezas de [LibreTracks](https://github.com/otonielpv/LibreTracks), de Otoniel Pérez Velarde. Quedaron en la rama `con-libretracks`, que ya no se actualiza.
