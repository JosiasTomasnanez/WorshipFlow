import { leader } from "../band/leader";
import type { Help } from "./help-list";

/** Lo que se agrega al tocar un repertorio. */
export const LIST_HELP: readonly Help[] = [
  {
    name: "¿Está todo listo?",
    does: "Está abajo del repertorio. Revisa que las canciones estén enteras, la batería, el volumen y que cada lado salga por donde tiene que salir.",
  },
  {
    name: "La lista",
    does: "Se abre tocando el título. Con todo parado, tocar una canción es pasar a ella. Con la música sonando queda como la que sigue, y «Pasar ahora» no espera: esta se va apagando mientras cuenta la otra.",
    known: "Live Crossfade",
  },
  {
    name: "Que siga sola",
    does: "Aparece en la última parte. Encendido, al terminar arranca la que sigue sin tocar nada. Apagado, queda lista y espera a que toques «Empezar».",
    known: "AutoLink y Cue Next Song",
  },
  {
    name: "Distinta, solo ese día",
    does: "Al armar el repertorio, tocá la canción: con «Orden» y con «Tono y tempo» elegís cómo va esa vez. Las demás veces va como siempre.",
  },
  {
    name: "Otra canción",
    does: "Si piden una que no estaba, se suma desde abajo de la lista. Queda justo después de la que suena, y guardada en el repertorio.",
  },
  {
    name: "El pad entre canciones",
    does: "Si queda sonando, sigue mientras hablan, y pasa solo al tono de la que empieza.",
    known: "Continue Pad",
  },
];

export const LIVE_HELP: readonly Help[] = [
  {
    name: "Orden",
    does: "Antes de empezar: qué partes van, en qué orden y cuántas veces. Al tocar, la app pasa sola de una a la otra.",
    known: "Arreglo",
  },
  {
    name: "Otros órdenes",
    does: "La misma canción puede tener varios, cada uno con su nombre: uno corto, uno para terminar. Se arman tocando el título, en «Tocarla en otro orden», y antes de empezar elegís cuál va.",
    known: "Arreglos",
  },
  {
    name: "Partes",
    does: "Está al lado de Orden. Si un corte no quedó bien, elegís vos dónde empieza cada parte, cómo se llama y de qué color va.",
    known: "Secciones",
  },
  {
    name: "Partes sin final",
    does: "Click, pad o los dos, en el lugar del orden que elijas: para hablar, orar o tocar libre. Suenan hasta que toques «Siguiente ya». Del click se sale en el compás que viene; del pad solo, la app cuenta antes para que entren todos juntos.",
    known: "Infinite Click",
  },
  {
    name: "Sonido",
    does: "Está al lado de Partes. En cada parte elegís si un instrumento se calla, baja o sube, y si entra el pad. Al tocar pasa solo, justo cuando empieza la parte, y después vuelve a como está en la mezcla. Más abajo elegís si cambia en otro compás, y si llega de a poco.",
    known: "Automations",
  },
  {
    name: "Terminar antes",
    does: "En «Orden», abajo de todo, dice cuánto dura la parte elegida. Con el menos le sacás de a un golpe del final, y la que sigue entra ahí. Es solo en ese lugar del orden.",
    known: "Trim Section",
  },
  {
    name: "Indicación",
    does: "En «Orden», abajo de todo. Es lo que tiene que saber la banda al llegar a esa parte: «Suave», «Entra la batería» o lo que escribas. La ven todos los que tocan, desde un poco antes, y las de la lista también las dice la voz guía de la app.",
  },
  {
    name: "Mis notas",
    does: "Acá arriba. Lo que vos no te querés olvidar en cada parte. Se ve arriba de la letra, solo en este equipo: los demás anotan lo suyo en el de ellos.",
  },
  {
    name: "Letra, acordes o los dos",
    does: "Acá arriba, en «Letra y acordes», cada uno elige qué ve en su pantalla. Los acordes también pueden ir en números, que quedan iguales aunque cambien el tono.",
  },
  {
    name: "Tono y tempo",
    does: "Se elige con la música en pausa. La app prepara las pistas de nuevo, y la próxima vez ya están listas. La batería y el click no cambian de tono. Si otra pista quedó en el de antes, en «Ajustar» elegí qué instrumento es.",
  },
  {
    name: "Tocar una parte",
    does: "Va ahí cuando termina la que está sonando. Alcanza con un toque. Con «Saltar ya» no espera.",
    known: "Reordenar en Vivo",
  },
  {
    name: "Click propio",
    does: "Acá arriba, en «Click», tocá «Uno propio» y elegí un sonido corto: un golpe en la mesa grabado con el celu sirve. La app lo recorta sola. El primero del compás puede ser otro.",
    known: "Custom Click",
  },
  {
    name: "Empezar por el medio",
    does: "Con la música parada, tocá una parte y después «Empezar»: entra contando. Si prendés «La banda entra de a poco», acá arriba en «Click», mientras cuenta ya se oye el compás de antes, cada vez más fuerte.",
    known: "Pre-roll",
  },
  {
    name: "Una vez más",
    does: "La parte se hace otra vez y después sigue. Es lo mismo que tocarla en el mapa.",
    known: "Loop en Vivo",
  },
  {
    name: "Repetir",
    does: "Da vueltas en la parte hasta que lo apagues.",
    known: "Loop Infinito",
  },
  {
    name: "Bajar la banda",
    does: "Las pistas se van de a poco y queda el click, para seguir tocando ustedes solos.",
    known: "Fade",
  },
  {
    name: "Espontáneo",
    does: "Para un momento libre, todo de un toque: la parte se repite, la banda se va de a poco y entra el pad. Con otro toque sigue la canción, y la banda vuelve justo con la parte que viene. En un celu está en la vista Pads.",
  },
  {
    name: "El click, más fuerte o más bajo",
    does: "Tocá las luces que marcan el pulso y aparecen los botones. En una pantalla grande están siempre a la vista, al lado.",
  },
  {
    name: "Voz guía",
    does: "Un compás antes de cada parte dice cuál viene y cuenta: «Coro, dos, tres, cuatro». Si saltan, repiten o cambian el orden, anuncia la que viene de verdad. Acá arriba se prende y se apaga, o se deja que solo la nombre, sin contar. Para que en una sola parte vaya distinto, está en «Orden», «Sonido». Su volumen es «Guía» en la mezcla. En el inicio, «Voz guía» es para grabarla con la voz de ustedes.",
    known: "Guide Cues",
  },
  {
    name: "Pedales y teclas",
    does: "Están en el inicio. Apretás un pedal, una tecla o un botón de un teclado MIDI, y elegís qué hace.",
    known: "MIDI Mapping",
  },
  {
    name: "Letra y luces",
    does: "Está en el inicio, en una compu. Le avisa a otro programa qué letra va, por ejemplo al que proyecta, y al de las luces qué parte empieza. No hay que marcar nada en la canción: pasan solos, aunque salten o repitan. También manda el tempo, para un delay o unas luces que lo sigan.",
    known: "MIDI Cues",
  },
  {
    name: "Separar los instrumentos",
    does: "Si la canción vino en un solo archivo, desde «Ajustar» la app la separa en voz, batería, bajo y lo demás. Lleva varios minutos, pero sigue sola: en el inicio se ve cómo va. Mientras tocan se frena, y después sigue.",
  },
  {
    name: "Ensayar",
    does: "Al abrir una canción, al lado de «Cargar la canción», o desde un repertorio. Elegís qué tocás y la pista suena sin eso, y la podés poner más lenta. Salís cuando quieras, aunque esté sonando, con la flecha de arriba. Nada de lo que muevas ahí cambia la mezcla con la que tocan.",
  },
  {
    name: "Solo pad",
    does: "Si algo sale mal: se apaga la banda y queda sonando el pad, en el tono de la canción. Después tocás la parte por la que quieren volver, y entra contando.",
  },
  {
    name: "El pad que va solo",
    does: "Acá arriba, en «Pad en esta canción», elegís si acompaña toda la canción, si queda sonando al terminar y con qué sonido: piano, cuerdas, voces, órgano y otros. El sonido también se cambia tocando, en la vista Pads.",
  },
  {
    name: "Terminar",
    does: "Baja el volumen en cinco segundos. Mientras baja te podés arrepentir.",
  },
  ...(leader
    ? [
        {
          name: "Banda",
          does: "Acá arriba. Los demás ven en su celu la letra, los acordes y la parte que viene, sin internet. Si tienen la app, entran en «Banda conectada» y escriben el número. Si no la tienen, apuntan la cámara al código y no instalan nada. A quien vos elijas, por ejemplo el director o quien está en el sonido, le aparecen también los botones y la mezcla. Si alguien pide manejar, al lado del título se prende un punto.",
          known: "Sync",
        },
        {
          name: "La letra en una tele",
          does: "Con «Banda» prendida, abrí el mismo link en la compu de la tele o del proyector y elegí «Letra para la gente» o «Letra para los coristas». Pasa sola, con la canción.",
        },
        {
          name: "Equipo de respaldo",
          does: "En «Banda». Un segundo equipo, con las mismas canciones (se las pasás desde el inicio, en «Pasar por el wifi») y su propio cable a la consola, sigue en silencio al que dirige. Si el primero falla, en el segundo tocás «Tomar la posta» y entra en el compás que viene, sin que la banda pare.",
        },
      ]
    : []),
];
