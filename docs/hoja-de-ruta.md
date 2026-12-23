# Hoja de ruta

Cada etapa termina con algo que se puede usar y una condición clara para darla por lista. La prioridad es que quede bien, no que salga rápido.

La medida es que no falte nada de lo que ya da Playback, la app de Secuencias. Función por función está en la [comparación](./comparacion.md).

## Etapa 0: cimientos y prueba en los equipos

- Base del proyecto: licencia, créditos, motor de audio y pruebas automáticas.
- Página **"Probar este equipo"**: se abre en cada celu, tablet o compu y dice si sirve para tocar en vivo.
- **Modo pianista**, con un himno de ejemplo:
  - la canción entera a la vista, con la onda de sonido y un color por parte; letra y acordes que acompañan;
  - ir a cualquier parte, repetir, bajar las pistas, pausar, terminar de a poco y quedarse solo con el pad;
  - consola con volumen, silencio, solo y lado de cada canal; pads en los 12 tonos;
  - **orden y partes:** antes de empezar se elige qué partes van, en qué orden y cuántas veces, y se corrigen los cortes a mano.
- La app web instalable y, para Android, también un APK que sigue sonando con otra app adelante.
- Fallas que se arreglan solas: una descarga cortada, un archivo dañado, el celu sin lugar o un hilo de audio que se cae.

**Lista cuando:** la prueba pasa en un equipo de cada tipo y la pantalla está aprobada. Es lo único que falta.

## Etapa 1: reproductor completo, sin nube

- Importar una carpeta o ZIP: reconoce solo los instrumentos, el tempo, el compás y el tono.
- Revisar las partes al importar, con el mismo editor que ya existe.
- Recortar el principio y el final, y que se apague sola al terminar.
- Click a gusto: sonido, subdivisiones, acentos, tap tempo y cuántos compases de cuenta previa.
- Partes de click o de pad sin final, que duran hasta que se las suelta.
- Qué hace el pad en cada canción: si arranca solo y dónde se calla.
- Mezcla propia de cada canción o una general para todas, y una pista de referencia que no sale por los parlantes.
- Más a mano mientras se toca:
  - click más fuerte o más bajo con dos botones, sin entrar a la mezcla, y que no lo baje el volumen general;
  - **Espontáneo:** un solo toque repite la parte, baja la banda y prende el pad;
  - en el celu, la primera línea de la letra que sigue.
- Medidores de volumen más grandes, que marquen el pico y muestren los dos lados.

Lo que hay que resolver para que cargar canciones sea confiable:

- Leer cada archivo entero al cargarlo, y avisar ahí si algo está dañado, no el domingo.
- Archivos que hoy no caen justo al saltar: M4A en fragmentos, MP3 de calidad variable con un pedazo roto y los que no dicen cuánto silencio traen al principio. Se convierten al cargarlos.
- Pistas de una misma canción grabadas a distinta frecuencia, y formatos que no se pueden leer: decirlo con el nombre del archivo.
- Guardar las canciones y lo que se arma con ellas en un lugar que escriba en el momento (IndexedDB u
  OPFS). Lo que usa hoy la app para las cosas chicas tarda unos segundos, y se pierde si se cierra antes.
- En el APK de Android, poder elegir archivos del celu y firmarlo con una clave fija, para actualizar sin desinstalar.

**Lista cuando:** suena una hora seguida con saltos y sin cortes en el equipo más flojo, y cargar una canción lleva menos de 5 minutos.

## Etapa 2: biblioteca en la nube y repertorios

- Entrada por link de invitación, sin contraseñas, con permisos (administrar, editar, tocar).
- Repertorio por fecha, con tono, tempo y orden propios. Con notas, y se puede duplicar el de otra fecha.
- Varios órdenes con nombre por canción, por ejemplo uno corto y uno largo.
- Cómo se pasa de una canción a otra: sigue sola, se enciman o espera con el pad. También en vivo, a cualquiera del repertorio y con un fundido.
- Click y pad sin canción, para un momento espontáneo, como un ítem más del repertorio.
- Buscar y filtrar por tono, tempo, tema o cuándo se tocó.
- Botón **"Dejar listo sin internet"**, que descarga y verifica todo.

**Lista cuando:** lo que se carga en la compu aparece en el celu, y en modo avión se toca el repertorio entero.

## Etapa 3: en vivo, con toda la banda

- **Toda la banda en la misma parte.** Un equipo dirige, el que está conectado a la consola, y los demás ven lo mismo al mismo tiempo por el wifi del lugar. Cómo funciona está en [La banda, en la misma parte](./banda-sincronizada.md).
- **Permisos:** quien dirige decide quién puede manejar la canción y quién solo mira.
- **Pianista:** además del pedal, que ya anda, con el teclado por MIDI donde el equipo lo permita. Se elige qué hace cada pedal.
- **Director:** desde el celu repite, salta o termina. O lo pide, y quien toca lo acepta con un toque.
- **Operador:** mezclador completo.
- **Músico:** su letra y acordes, y ensayo en casa bajando su instrumento.
- **Voz guía** en español, o grabada por el equipo. Anuncia la parte que de verdad sigue: la que viene grabada en un multitrack anuncia la original, aunque se haya cambiado el orden.
- **Cambios por parte:** que un instrumento suba, baje o se calle solo al llegar al coro.
- **Chequeo previo:** archivos, batería y prueba de izquierda y derecha.
- **Plan B:** exportar el repertorio para abrirlo en LibreTracks.

**Lista cuando:** quien toca el piano hace un ensayo completo sin ayuda.

## Etapa 4: taller de canciones

- Separar con IA una canción entera en voz, batería, bajo y resto, en la propia compu.
- Marcar las secciones solo, escuchando la voz guía del multitrack.
- Pegar letra con acordes de cualquier lado y que se ordene sola.
- **Canción sin pistas:** con los acordes y el tempo arma click, voz guía y pad.

**Lista cuando:** de un MP3 se llega a una canción tocable con menos de 10 minutos de trabajo.

## Etapa 5: versión instalable y muchas salidas

- Programa para Windows y Mac con el mismo motor, para mandar cada instrumento a su propio canal de una consola USB.

**Lista cuando:** llegan a la consola 8 o más canales separados.

## Ideas para después, sin compromiso

- Señales para la compu que proyecta la letra y para las luces (MIDI y SMPTE), o proyectarla desde acá.
- Un segundo equipo tocando en paralelo, que sigue si el primero falla.
- Banda virtual que toque batería y bajo a partir de los acordes.
- Grabar ensayos.
