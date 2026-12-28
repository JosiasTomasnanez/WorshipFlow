# WorshipFlow

Reproductor de pistas para tocar en vivo en una iglesia: app web instalable que funciona sin
internet. El rumbo y las etapas están en `docs/hoja-de-ruta.md`; lo que ya hace la app de Secuencias
y no tiene que faltar, en `docs/comparacion.md`.

## Reglas que no se negocian

- **Nada de canciones en el repositorio.** Ni audio, ni letras, ni claves: es público.
  `npm run check:repo` lo controla. La única excepción es el himno de ejemplo, de dominio público.
- **Nada personal.** No nombrar a la iglesia, a su gente ni a sus equipos en archivos ni commits.
- **No se copia código de otros programas.** Lo que se usa de afuera es una biblioteca con su licencia, que
  aparece en «Acerca de». Las primeras versiones usaban piezas de LibreTracks: están en la rama
  `con-libretracks`, que no se toca, y no se vuelve a mirar su código para escribir el nuestro.

## Estructura

| Carpeta              | Qué hay                                                    |
| -------------------- | ---------------------------------------------------------- |
| `crates/wf-decode`   | Lee pistas por partes y salta a la muestra exacta          |
| `crates/wf-encode`   | Guarda pistas en FLAC con índice completo                  |
| `crates/wf-intake`   | Recibe una canción nueva: la convierte si hace falta y reconoce qué es cada pista |
| `crates/wf-listen`   | La escucha: tempo, compás y uno, tono, y cuándo habla la voz guía |
| `crates/wf-words`    | Entiende qué parte nombra la voz guía de una canción, sin internet |
| `crates/wf-split`    | Separa una canción que vino entera en voz, batería, bajo y lo demás, sin internet |
| `crates/wf-stretch`  | Hace otra versión de una pista, en otro tono o a otro tempo |
| `crates/wf-engine`   | Reloj, saltos, mezcla y click. Corre en el hilo de audio   |
| `crates/wf-feeder`   | Llena los buffers del motor desde otro hilo, en el orden armado |
| `crates/wf-demo`     | Himno de ejemplo: genera sus 16 pistas                     |
| `crates/wf-band`     | La banda de la app: toca una canción a partir de sus acordes, con instrumentos grabados |
| `crates/wf-medley`   | Une partes de varias canciones en una sola pista, en el cuadro exacto |
| `crates/wf-wasm`     | El motor y el lector, compilados para el navegador         |
| `crates/wf-desk`     | El programa para compu: muestra la app en una ventana del navegador y atiende a la banda por el wifi |
| `apps/web/src`       | `audio/` puente con el motor, `song/` la canción, su orden y dónde se guarda, `home/` inicio y lista, `load/` cargar, `score/` armar una con los acordes, `medley/` armar una con partes de otras, `split/` separar una que vino entera, `adjust/` revisar, `setlist/` armar repertorios, `copy/` llevar una canción a otro equipo y la copia de todo, `live/` modo pianista, `band/` la banda conectada, `voice/` la voz que anuncia las partes, y cómo se graba una propia, `tuner/` el afinador, `check/` prueba del equipo y «Antes de tocar» |
| `apps/web/sw`        | Guarda la app para abrirla sin internet. Corre aparte de la página |
| `apps/web/maqueta`   | El modo pianista como página suelta, para mostrar          |
| `apps/android`       | La app web como APK. Suma lo que un navegador no da: seguir sonando con otra app adelante, abrir una canción desde WhatsApp y atender a la banda por el wifi |

## Comandos

```bash
cargo test --workspace      # motor y lo que escucha; necesita ffmpeg y los instrumentos
node scripts/build-instruments.mjs   # baja los instrumentos de la banda. `npm run wasm` ya lo hace
node scripts/build-voice.mjs         # arma la voz guía, unos 2 minutos. `npm run wasm` ya lo hace
node scripts/build-words.mjs         # baja y achica lo que entiende a la voz guía. `npm run wasm` ya lo hace
node scripts/build-split.mjs         # baja y achica lo que separa una canción. `npm run wasm` ya lo hace
cargo clippy --workspace --all-targets && cargo fmt --all
npm run wasm                # compila los módulos; hace falta antes de `npm test` y `npm run dev`
npm test                    # interfaz y el servidor de la banda, que necesita Java
npm run build && npm run test:e2e -- --trace off   # en un navegador, con sonido y sin internet
npm run lint                # `npm run format` corrige lo que se puede
npm run check:repo
scripts/build-apk.sh        # necesita el SDK de Android; si no está, que lo haga GitHub con `[android]`
scripts/sign-apk.sh         # lo firma. Sin la clave en `ANDROID_KEY`, con una de descarte
scripts/test-nearby.sh      # entrar a la banda con el código solo, en una red armada en esta compu. Solo en Linux
scripts/build-desk.sh       # el programa para esta compu. Los tres los arma GitHub con `[compu]`
```

## Convenciones

- Identificadores en inglés, también los nombres de pruebas en Rust. Comentarios, documentos,
  commits y descripciones de las pruebas web en español.
- Los textos de la app van en español rioplatense, sin tecnicismos: la usa alguien mientras toca.
- Los comentarios explican por qué, no qué.
- Con `[iphone]` en el mensaje, GitHub también prueba el commit en el Safari de un iPhone simulado, con los
  dos últimos iOS. Con `[android]`, además arma el APK y lo prueba en un celu simulado. Tardan una media
  hora: van cuando el cambio puede afectar a esos equipos. Con `[compu]`, arma el programa para Windows, Mac y Linux, y
  lo prueba en los tres.
- Lo que se suma a la app con otra licencia aparece solo en «Acerca de», si trae su `LICENSE`. Lo que
  Vite no ve pasar (estilos, tipografías) se anota en `HIDDEN`, en `vite.config.ts`.

## Pantallas

- **El color dice en qué parte de la canción estamos.** `data-tone` elige el tono y de ahí salen
  `bright` y `pale`; lo demás es gris. No se usan colores sueltos. Sale siempre de `toneOf` (`song/tone.ts`): es el que
  le toca por lo que es, o el que eligieron para las que se llaman así. Cambia solo cómo se ve: un coro pintado de rosa
  sigue siendo un coro para las luces, los acordes y «todos los coros».
- El modo en vivo entra entero sin deslizar, desde 360×560 (celu chico con la barra del navegador)
  hasta 1366×768. La lista está en `e2e/app.spec.ts`, que lo controla, pero mirarlo igual. También con
  una canción de veinte partes y nombres largos.
- Los tamaños de pantalla son las variantes `flat`, `half`, `tight`, `tiny`, `low`, `tall` y `desk` de
  `styles.css`. Los altos son fijos: tocando, nada cambia de lugar.
- Tiene que verse igual en un equipo que no se actualiza: Chrome 111 o Safari 16.4, de 2023. Antes de usar
  algo nuevo de CSS, mirar desde cuándo existe. Con `E2E_CHROME=<ruta>` las pruebas corren en un Chrome
  viejo. GitHub las corre siempre también en uno de 2023, y el Android simulado ya trae otro. Ahí el «sin internet» simulado no alcanza a lo que pide un hilo: lo que
  dependa de eso falla sin que la app esté mal.
- Los nombres de partes y de pistas van con `ui/name.tsx`, que los achica o los parte para que se lean
  enteros. Los escribe cada equipo y pueden ser largos. Que nada se salga por el costado lo controla
  `e2e/long-names.spec.ts`: una pantalla nueva se suma ahí.
- Un botón que se usa tocando es un `ui/touch-button.tsx`, que responde al apoyar el dedo. Salvo el
  que enciende el audio o abre un panel (`onTap`): ese tiene que esperar al clic. El de un dedo va a lo que haya ahí
  cuando se levanta, no a donde se apoyó. Con el mouse eso no pasa: con `E2E_FINGER=1` las pruebas tocan con el dedo.
- El segundo toque de un doble toque no hace otra cosa. Un botón que cambió por un toque no acepta, por
  medio segundo, otro en el mismo lugar; uno en otro lado, sí. Si cambió solo, ninguno (`ui/press.ts`). Un panel que
  se abre (`ui/sheet.tsx`) hace lo mismo: si no, se cerraría solo, o borraría la canción. En las pruebas, `unfold`.
- Una frase es un solo texto (`` {`Compás ${n}`} ``). En pedazos, un iPhone la lee como cosas sueltas.
- Medir un texto traba la pantalla de un celu lento. `ui/use-fit.ts` y `ui/name.tsx` lo hacen una vez y
  todos juntos: lo que se agregue, igual.
- Lo primero que se pinta después de un toque ya es lo definitivo. Si una medida cambia con el
  contenido, se le pasa a `ui/use-size.ts`: el navegador avisa tarde y se vería un parpadeo.
- Lo que se enciende no cambia de ancho (ni negrita, ni otra letra): cortaría el nombre o correría al
  resto.
- **La tapa de una canción es su propio sonido, en redondo** (`home/ring.ts`), y la de un repertorio, la reunión entera.
  Donde se la nombre para reconocerla va su disco (`home/disc.tsx`), y el logo no se cambia por uno.
- **Lo que se mueve es corto, suave y no estorba.** Las animaciones están juntas en `styles.css`, adentro de
  `prefers-reduced-motion: no-preference`, y mueven solo `opacity`, `translate`, `scale` y `rotate`: lo demás traba un
  celu lento. Se puede tocar antes de que terminen. En la pantalla de tocar se mueven solo los paneles, al abrirse.
- **La entrada con el logo** va escrita en `index.html`, la enciende `compat.js` y la saca `ui/splash.ts` apenas hay algo para
  mostrar. Solo al abrir la app: si la dirección ya dice una pantalla, están volviendo. En Android arranca con el mismo dibujo
  quieto (`res/drawable/mark.xml` y `splash.xml`): si cambia el tamaño en uno, cambia en los dos.
- De una pantalla a otra se pasa con `ui/passage.ts`, que lleva el disco que se tocó hasta su lugar en la nueva. Es un
  agregado: donde no existe, o si el equipo es lento, se cambia de una vez y anda igual. En Chrome 111 a 113 existe, pero
  congelaba la app: ahí tampoco va.
- La app nunca se recarga ni se actualiza sola mientras está abierta.
- Sin internet abre con lo que guarda `sw/sw.ts`. Si Safari se lo saltea, con la copia común del
  navegador, que se pide con el `Cache-Control` de `/` en `public/_headers`. `ui/offline.ts` pregunta cada
  vez si está todo guardado, y dice la verdad.
- Lo que se guarda va por `ui/memory.ts`. `localStorage` tarda unos segundos en llegar al disco y se pierde
  si cierran la app antes; por eso en Android lo guarda `Main.java`.
- Una falla se arregla sola si se puede: se baja de nuevo, se rehace el archivo o se levanta otro
  lector, sin cortar la música. Si no se puede, un cartel dice qué hacer, nunca un código de error.
- Las funciones que también tiene Playback, la app de Secuencias, van con las mismas ideas y teclas.
  El nombre que usa ella se aclara en la ayuda (`live/help.tsx`).
- Lo que se puede pedir con un pedal, una tecla o un botón MIDI está en `live/pedals.ts`. Lo que elige cada uno va
  antes que las teclas de siempre, y vale para ese equipo.

## Banda conectada

- **Por la red nunca viaja «cambiá ahora».** Viaja por dónde iba la canción y a qué hora, y cada pantalla sigue
  sola (`band/forward.ts`). El sonido no depende de la red en ningún caso.
- La mezcla se manda solo a quien la tiene a la vista, y se frena si deja de pedirla (`band/consoles.ts`). De lo que
  mueven viaja el cambio, no la mezcla entera (`band/shift.ts`): si no, dos personas a la vez se pisarían.
- El que entra encuentra solo al que dirige (`Nearby.java`, `nearby.rs`): pregunta por el wifi y le contestan un puerto. El
  código nunca viaja en esa pregunta, porque la oye cualquiera. Si la red no deja, se entra con la dirección. Preguntar no
  puede trabarse: lo que va a una dirección vacía queda guardado unos segundos y llena el canal.
- Lo que se ve distinto en cada pantalla (`song/reading.ts`, `song/notes.ts`, `band/capo.ts`) es otra copia de la canción,
  hecha solo para mostrarla. Lo que va al motor, a la banda y a guardarse es siempre la de verdad.
- La atienden `Band.java` en Android y `crates/wf-desk` en una compu. Lo que cambie en uno cambia en el otro: los dos
  pasan las pruebas de `apps/android/test/suite.mjs`.
- Un equipo de respaldo (`band/relief.ts`) es uno más de los que miran, con las canciones propias. **Nunca entra solo:** si
  se cortó nada más que el wifi, el otro sigue sonando. Entra en un compás, a la hora en que el otro iba a llegar ahí.
- El programa de la compu usa siempre el mismo puerto (7077): el navegador guarda las canciones por dirección, y con otro
  no estarían.
- La página de los demás (`banda.html`) llega sin `https`. Ahí no hay `wakeLock`, `crypto.randomUUID`,
  `navigator.storage` ni `serviceWorker`: lo que comparta con la app no puede contar con eso.
- Lo que llega de otro equipo puede ser cualquier cosa: pasa por `readUp`, y lo que no se entiende no se hace.
- Los avisos por MIDI a otros programas (`live/signals.ts`) salen de la letra y de las partes: no se marca nada en la
  canción. Se mandan con la hora exacta y un poco antes, porque casi siempre el otro programa está adelante y el
  navegador deja mirar una vez por segundo. Una parte se avisa cuando se oye, no cuando el motor la calcula.
- El reloj MIDI (`live/ticker.ts`) no puede perder ni repetir un pulso: quien los recibe los cuenta. Dónde va el sonido
  se mide con algo de error, así que cada medida lo corrige apenas; si no, al otro le temblaría el tempo.
- `e2e/apart.ts` mide cuánto difieren dos pantallas. Más de 100 milisegundos es una falla.

## Audio

- **La muestra N es siempre la misma**, se llegue tocando o saltando. Toda prueba de saltos incluye
  volver hacia atrás: el lector de FLAC de Symphonia pierde bloques ahí, por eso existe `flac.rs`.
- **Nada desplaza una pista.** Lo dañado o lo que falta suena como silencio del mismo largo.
- **`Engine::process` no reserva memoria, no espera y no puede fallar.** En el navegador tiene 3
  milisegundos; si entra en pánico, la banda se queda sin pistas. Lo controla `tests/abuse.rs`.
- **Nunca se corta la música para saltar.** Si el destino no está listo, se espera al compás
  siguiente.
- **El motor de una canción se va solo cuando `process` contesta `false`.** Hasta entonces sigue conectado, en silencio:
  si se lo desconecta antes, el navegador lo guarda para siempre, con varios megas por canción (`audio/player.ts`).
- **Cuánto sonido se prepara lo decide cada equipo.** Empieza con lo que da el navegador y, si hubo cortes, pasa a
  más (`audio/reserve.ts`): el motor se entera más tarde de cada toque. `stage.ts` da por hecho lo último que se
  pidió hasta que contesta. Con `E2E_AMPLE=1` las pruebas corren así.
- **Lo que se mueve al ensayar no se guarda.** «Ensayar» arma su propia mezcla (`live/rehearsal-mix.ts`): la de
  tocar queda como estaba. Más lento es otra versión de las pistas, y se guardan las de las últimas tres canciones. Del
  ensayo se sale siempre, también sonando; tocando de verdad, salir sin querer cortaría la música, y no se puede.
- **Casi siempre hay dos canales de salida.** Más, solo con una consola por USB y si lo eligieron
  (`audio/outputs.ts`). Un `Route` dice por cuáles sale algo; los lados son los dos del par que le tocó. Lo que saca
  sonido por su cuenta, como el pad, tiene que hacerle caso. Cómo se reparten está en `live/spread.ts`.
- **El código de tiempo** (`timecode.rs`, `live/timecode.ts`) dice por qué lugar de la grabación se va, no cuánto hace
  que suena. Su canal no lo usa nadie más, no le llega ningún volumen y nunca es uno de los dos primeros: por un parlante
  es un chillido. Entre dos canciones lo dice siempre una sola. Lo que se le cambie se mide con un lector hecho por otros,
  como libltc, que no se suma a la app.
- Lo que el motor sabe de cada parte viaja en un orden fijo (`encodeMarks`, en `audio/protocol.ts`). Si cambia, hay que
  compilar los módulos antes de probar: con los de antes, las pruebas no terminan.
- **Lo que cambia solo en una parte** (`song/scene.ts`) es de ese lugar del orden, no de la grabación, y se multiplica
  con la mezcla. Lo que vuelve se oye desde donde entra; lo que se calla espera al compás. Si cambia más adelante
  (`from`), hasta ahí sigue como en la de antes. Que termine unos golpes antes (`less`) también es de ese lugar, y no se
  copia a las demás.
- **El orden lo arma el lector, no el motor.** `wf-feeder` lee la grabación salteada y une los cortes
  con un fundido que termina justo en el compás; el motor ve una canción común.
- **La grabación no se cambia.** Otro tono u otro tempo son archivos aparte (`version-…`), que
  `song/workshop.ts` deja listos antes y borra cuando no hacen falta. Mientras se toca, no trabaja.
- **«Entra antes»** (`early`) adelanta el sonido, no el compás: la parte sigue empezando donde dice.
  Si no hay tiempo o no está listo, se entra en el compás. Nunca demora un salto.
- Los instrumentos de la banda son grabaciones libres que se bajan al compilar: al repositorio no entran. Con
  qué fuerza se suma cada músico está en `crates/wf-band/entrances.json`, que leen el motor y la pantalla.
- La voz guía la decide el motor (`voice.rs`), que es el que sabe qué parte viene de verdad: la pantalla no
  puede llegar a tiempo. Las palabras las dice un modelo libre al compilar (`scripts/build-voice.mjs`), y la
  primera vocal de cada una cae justo en el golpe. Una grabada por el equipo pasa por el mismo `voice/settle.ts`. Lo
  que oye el micrófono no sale del equipo, y se suelta apenas se termina de grabar.
- Una indicación (`hint`) es de ese lugar del orden, como lo de `scene.ts`. Las de `song/hints.ts` también se dicen: están
  una por una en `HINTS`, de `scripts/voice-words.mjs`. Una nueva se escucha antes con un reconocedor de voz: «Sin batería»
  se entendía «batería».
- Qué tan fuerte suena cada canción se empareja al cargarla (`live/evenness.ts`) y queda en su mezcla, no en la grabación.
- Adentro un acorde se escribe de una sola manera (`song/spelling.ts`), venga como venga: si no, la banda, el
  cambio de tono y la pantalla lo entenderían distinto.
- La app sale a internet para una sola cosa: leer la carpeta de Drive que conectaron (`load/drive.ts`). Lo demás está
  cerrado en `public/_headers` y, en Android, en `Main.java`. Lo normal es elegir los ZIP con el selector del
  equipo, que no pide nada. Conectar la carpeta es aparte y necesita una llave de Google: la escribe quien la conecta, o va
  puesta al compilar con el secreto `DRIVE_KEY`. No va al repositorio, ni en una dirección, donde quedaría anotada.
- Una canción que llega de otro equipo (`copy/`) se revisa entera antes de reemplazar a la que está: el archivo
  pudo cortarse en el camino o cambiarlo cualquiera. Lo que se sume a `Recording` se suma también en
  `copy/format.ts`; el tipo lo exige. Por el wifi (`copy/lender.ts`, `copy/borrower.ts`) viaja ese mismo archivo, de a pedazos
  que pide el que recibe, y solo mientras el que las da tiene abierta esa pantalla. Lo que acá es distinto no se reemplaza
  si no lo marcaron. Si dos copias traen la misma, gana la más nueva (`made`), sin preguntar.
- Qué falta guardar en la copia de todo se sabe por una marca de cada canción (`copy/backup.ts`), que se anota cuando
  el archivo ya salió del equipo. Lo que cambie al tocar y no sea para guardar, que no entre en esa marca.
- Al cargar, la app escucha la voz guía y les pone nombre a las partes (`load/naming.ts`, `wf-words`). No transcribe:
  elige entre las frases de `scripts/part-words.mjs`, y si no está segura no pone nada. Un nombre equivocado puede pasar
  de largo; uno que falta, se ve. Después de tocar cualquiera de las dos cosas, medir con muchas voces: el ejemplo
  `hear` de `wf-words` dice qué entiende de una carpeta de frases.
- **Separar no cambia cómo suena la canción:** «Lo demás» es lo que queda al sacar la voz, la batería y el bajo, así que
  las cuatro pistas juntas son la grabación, muestra por muestra. Si una de esas tres no está, sus restos quedan ahí. Lo que
  separa pesa 10 MB y casi nadie lo usa, así que no se baja con la app: la primera vez hace falta internet, y queda
  guardado (`SELDOM`, en `vite.config.ts`). La canción se escucha de a once segundos, y cada hilo mira un pedazo distinto:
  necesita unos 200 MB, así que en un equipo con poca memoria van menos.
- **Se separa por atrás** (`split/splitter.ts`): sigue al cambiar de pantalla y, si la cierran, retoma desde lo que ya
  había anotado. Lo que necesite el equipo entero pide silencio con `split/use-quiet.ts`. Mientras tanto la pueden estar
  corrigiendo: quien cambie una canción por atrás lo hace con `song/editing.ts`, o lo que guarde esa pantalla lo pisa.
- Un medley se une una vez y queda como una canción más: para tocar, mezclar o copiar no hay ningún caso aparte. Qué va
  en cada cuadro lo decide `song/medley.ts`; las canciones de donde sale no se tocan.
- Los archivos de prueba se generan en el momento, con código o con ffmpeg.
- Lo que se reconoce de una canción es una propuesta: la pantalla lo muestra y se corrige. Si no hay cómo saberlo,
  `wf-listen` lo dice y no inventa.
- Para medir velocidad: `cargo run --release -p wf-encode --example speed`.
