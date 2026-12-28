import { DownloadError } from "./download";
import { MediaError } from "./media";
import type { Problem } from "./media.worker";

/** Un problema que ya viene contado para quien usa la app. */
export class Explained extends Error {}

const ABSENT = "Falta bajar una parte de la app. Conectate a internet y probá de nuevo.";
const UNREADABLE = "No se pudo leer una pista guardada. Probá de nuevo: se vuelve a preparar.";

const MESSAGES: Partial<Record<Problem, string>> = {
  busy: "La app está abierta en otra pestaña o ventana. Cerrala y probá de nuevo.",
  full: "No hay espacio para guardar las pistas. Liberá unos 100 MB y probá de nuevo.",
  blocked:
    "El navegador no deja guardar archivos. Si es una ventana de incógnito, abrila en una común.",
  damaged: UNREADABLE,
  unreadable: UNREADABLE,
  unsupported: UNREADABLE,
  missing: UNREADABLE,
  offline: ABSENT,
};

/** Qué pasó y qué se puede hacer, para mostrarle a quien está usando la app. */
export function explain(error: unknown): string {
  if (error instanceof DownloadError) return ABSENT;
  if (error instanceof Explained) return error.message;
  const known = error instanceof MediaError && MESSAGES[error.problem];
  if (known) return known;
  const detail = error instanceof Error ? error.message : String(error);
  return `No se pudo cargar. Cerrá las demás apps y probá de nuevo. Si sigue igual, mandanos una captura de esto: ${detail}`;
}
