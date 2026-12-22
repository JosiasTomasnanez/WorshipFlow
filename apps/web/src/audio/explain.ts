import { MediaError } from "./media";
import type { Problem } from "./media.worker";

const MESSAGES: Partial<Record<Problem, string>> = {
  busy: "La app está abierta en otra pestaña o ventana. Cerrala y probá de nuevo.",
  full: "No hay espacio para guardar las pistas. Liberá unos 100 MB y probá de nuevo.",
  blocked:
    "El navegador no deja guardar archivos. Si es una ventana de incógnito, abrila en una común.",
};

/** Qué pasó y qué se puede hacer, para mostrarle a quien está usando la app. */
export const explain = (error: unknown): string =>
  (error instanceof MediaError && MESSAGES[error.problem]) ||
  `Algo no funcionó: ${error instanceof Error ? error.message : String(error)}`;
