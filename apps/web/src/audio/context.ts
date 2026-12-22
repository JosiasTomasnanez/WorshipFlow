/**
 * Prepara la salida de audio. Hay que llamarla directamente desde el toque en un botón, sin
 * esperar nada antes, y con la frecuencia de la canción: así no hay que convertir las pistas.
 */
export function openAudio(sampleRate: number): AudioContext {
  // En iPhone, sin esto la llave de silencio del costado también calla las pistas.
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = "playback";
  const context = new AudioContext({ sampleRate, latencyHint: "interactive" });
  void context.resume();
  return context;
}
