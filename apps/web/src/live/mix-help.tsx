import { Sheet } from "../ui/sheet";
import { type Help, HelpList } from "./help-list";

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
    name: "Toda la canción",
    does: "Tocando el título, en «Mezcla». Sube o baja la canción entera, porque unas vienen grabadas más fuerte que otras. Las que cargues desde ahora ya quedan parejas; en las de antes, tocá «Emparejarla con las demás».",
    known: "Song Specific Master",
  },
  {
    name: "Master",
    does: "El volumen de todo junto. Con el click aparte baja lo que oye la gente, y el click les sigue llegando igual a los músicos.",
  },
];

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
