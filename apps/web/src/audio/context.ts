import { shell } from "../ui/shell";

/** Al cambiar de una salida a otra, por un momento hay dos. */
let open = 0;

/**
 * Prepara la salida de audio. Hay que llamarla directamente desde el toque en un botón, sin
 * esperar nada antes, y con la frecuencia de la canción: así no hay que convertir las pistas.
 */
export function openAudio(sampleRate: number): AudioContext {
  // En iPhone, sin esto la llave de silencio del costado también calla las pistas.
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = "playback";
  // Que el equipo prepare más sonido por adelantado: tarda un poco más en responder a un toque, que acá no
  // importa, y aguanta mejor cuando está exigido.
  const context = new AudioContext({ sampleRate, latencyHint: "playback" });
  shell?.sounding(++open > 0);
  context.addEventListener("statechange", () => {
    if (context.state === "closed") shell?.sounding(--open > 0);
  });
  void context.resume();
  return context;
}
