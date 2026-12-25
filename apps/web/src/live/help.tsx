import { leader } from "../band/leader";
import { Sheet } from "../ui/sheet";

interface Help {
  name: string;
  does: string;
  /** Cómo se llama en Secuencias, para quien viene de ahí. */
  known?: string;
}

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
    does: "Está al lado de Orden. Si un corte no quedó bien, elegís vos dónde empieza cada parte y cómo se llama.",
    known: "Secciones",
  },
  {
    name: "Partes sin final",
    does: "Click, pad o los dos, en el lugar del orden que elijas: para hablar, orar o tocar libre. Suenan hasta que toques «Siguiente ya». Del click se sale en el compás que viene; del pad solo, la app cuenta antes para que entren todos juntos.",
    known: "Infinite Click",
  },
  {
    name: "Sonido",
    does: "Está al lado de Partes. En cada parte elegís si un instrumento se calla, baja o sube, y si entra el pad. Al tocar pasa solo, justo cuando empieza la parte, y después vuelve a como está en la mezcla.",
    known: "Automations",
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
    does: "Un compás antes de cada parte dice cuál viene y cuenta: «Coro, dos, tres, cuatro». Si saltan, repiten o cambian el orden, anuncia la que viene de verdad. Se prende y se apaga acá arriba, y su volumen es «Guía» en la mezcla. En el inicio, «Voz guía» es para grabarla con la voz de ustedes.",
    known: "Guide Cues",
  },
  {
    name: "Pedales y teclas",
    does: "Están en el inicio. Apretás un pedal, una tecla o un botón de un teclado MIDI, y elegís qué hace.",
    known: "MIDI Mapping",
  },
  {
    name: "Ensayar",
    does: "Al abrir una canción, al lado de «Cargar la canción», o desde un repertorio. Elegís qué tocás y la pista suena sin eso, y la podés poner más lenta. Nada de lo que muevas ahí cambia la mezcla con la que tocan.",
  },
  {
    name: "Solo pad",
    does: "Si algo sale mal: se apaga la banda y queda sonando el pad, en el tono de la canción. Después tocás la parte por la que quieren volver, y entra contando.",
  },
  {
    name: "El pad que va solo",
    does: "Acá arriba, en «Pad en esta canción», elegís si acompaña toda la canción y si queda sonando al terminar.",
  },
  {
    name: "Terminar",
    does: "Baja el volumen en cinco segundos. Mientras baja te podés arrepentir.",
  },
  ...(leader
    ? [
        {
          name: "Banda",
          does: "Acá arriba. Los demás ven en su celu la letra, los acordes y la parte que viene, sin internet y sin instalar nada. A quien vos elijas, por ejemplo el director, le aparecen también los botones. Si alguien pide manejar, al lado del título se prende un punto.",
          known: "Sync",
        },
        {
          name: "La letra en una tele",
          does: "Con «Banda» prendida, abrí el mismo link en la compu de la tele o del proyector y elegí «Letra para la gente» o «Letra para los coristas». Pasa sola, con la canción.",
        },
      ]
    : []),
];

export const MIX_HELP: readonly Help[] = [
  {
    name: "Las perillas",
    does: "Suben y bajan cada cosa. Con dos toques seguidos vuelven a donde estaban al principio.",
  },
  {
    name: "Click aparte",
    does: "El click y la voz guía salen por la izquierda, y toda la música por la derecha. Es para el cable que se abre en dos: la izquierda va a los auriculares de los músicos y la derecha a los parlantes, así la gente no oye el click. Otro toque deja todo de los dos lados.",
    known: "AutoPan",
  },
  {
    name: "Grupos",
    does: "Una perilla para cada familia. La de Batería, por ejemplo, mueve juntos el bombo, el redoblante y los platos.",
  },
  {
    name: "De a uno",
    does: "Una perilla para cada pista, si querés tocar una sola cosa de una familia.",
  },
  {
    name: "I y D",
    does: "Por qué lado sale: izquierda, derecha o los dos.",
  },
  {
    name: "Salidas",
    does: "Con la consola conectada por USB a una compu, cada instrumento puede salir por su propio canal. Se prende en el inicio, en «Salidas a la consola». Ahí, en vez de I y D están los números de los dos canales que le tocaron.",
    known: "Bus Routing",
  },
  {
    name: "M",
    does: "Lo calla. Si queda marcada a medias, hay algo de esa familia que está callado.",
    known: "Mute",
  },
  {
    name: "S",
    does: "Calla a todos los demás, para oír eso solo. El click sigue.",
    known: "Solo",
  },
  {
    name: "Borde de color",
    does: "En esta parte ese instrumento se calla, baja o sube solo, porque así lo armaron en «Sonido». Para que todo suene como en las perillas, tocá el título y apagá «Cambios por parte».",
    known: "Automations",
  },
  {
    name: "Original",
    does: "Aparece si la canción trae también la grabación entera. No suena con la banda. Con «Oír» la escuchan sola, junto con el click, para sacarse una duda en el ensayo.",
    known: "Reference",
  },
  {
    name: "Master",
    does: "El volumen de todo junto. Con el click aparte baja lo que oye la gente, y el click les sigue llegando igual a los músicos.",
  },
];

export const HelpList = ({ entries }: { entries: readonly Help[] }) => (
  <dl className="space-y-3.5">
    {entries.map(({ name, does, known }) => (
      <div key={name}>
        <dt className="flex items-baseline justify-between gap-3 font-semibold">
          {name}
          {known && <span className="shrink-0 text-sm font-medium text-soft">{known}</span>}
        </dt>
        <dd className="mt-0.5 text-soft text-pretty">{does}</dd>
      </div>
    ))}
  </dl>
);

/** Se abre desde la mezcla, que es donde aparece la duda. */
export const MixHelp = ({ onClose }: { onClose: () => void }) => (
  <Sheet
    title="Qué hace cada cosa"
    detail="A la derecha, cómo se llama en Secuencias."
    onClose={onClose}
    letKeys
  >
    {() => <HelpList entries={MIX_HELP} />}
  </Sheet>
);
