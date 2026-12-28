import { explain } from "../audio/explain";
import { MediaError } from "../audio/media";
import { NoRoom } from "../audio/room";
import { PassError, type PassProblem } from "../copy/borrower";
import { CopyError } from "../copy/format";
import type { LeftOut } from "../song/recording";
import type { Refused } from "./collect";
import { DriveError, type DriveProblem } from "./drive";
import { NothingToPlay } from "./load-song";

/** Qué pasó con un archivo que no se pudo usar, y qué se puede hacer. */
export const REFUSED: Record<Refused["problem"], string> = {
  cut: "Está incompleto: la descarga se cortó. Bajalo de nuevo.",
  locked: "Tiene contraseña. Abrilo primero con ella y elegí las pistas que trae.",
  strange: "Está comprimido de otra forma. Abrilo primero y elegí las pistas que trae.",
  packed: "Es un RAR o algo parecido. Abrilo primero y elegí las pistas que trae.",
  other: "No es un audio que se pueda leer. Sirven WAV, AIFF, FLAC, MP3 y M4A.",
  damaged: "Llegó incompleta o dañada. Pasala de nuevo desde el otro equipo.",
  newer: "La hizo una versión más nueva de la app. Actualizá la de este equipo y probá otra vez.",
  away: "No se pudo leer. Si está en la nube, fijate que haya internet o bajalo antes a este equipo.",
};

/** Por qué falta una pista en una canción que sí se cargó. */
export const LEFT: Record<LeftOut["reason"], string> = {
  silent: "está vacía",
  unsupported: "es de un tipo que no se puede leer",
  unreadable: "está dañada",
};

/** Por qué no se pudo leer la carpeta compartida, o bajar algo de ella. */
export const UNREACHED: Record<DriveProblem, string> = {
  offline: "Se cortó internet. Lo que ya se bajó quedó cargado, y lo demás sigue en la carpeta.",
  key: "Google no acepta esa llave. Fijate que esté entera y que sirva para «Google Drive API».",
  asleep: "La llave está bien, pero en su proyecto falta habilitar «Google Drive API».",
  private: "No se puede ver. Fijate que esté compartida con «Cualquier persona con el enlace».",
  busy: "Google no lo deja bajar por ahora: hubo muchos pedidos seguidos. Probá más tarde.",
  unknown: "Google contestó algo que la app no entiende. Probá de nuevo en un rato.",
};

/** Por qué no se pudieron traer las canciones de otro equipo. */
export const UNPASSED: Record<PassProblem, string> = {
  code: "Ese código no es, o lo cambiaron. Fijate cuál muestra ahora el otro equipo.",
  closed:
    "El otro equipo no las está dando. Allá tienen que abrir esta misma pantalla, tocar «Dar las de este equipo» y dejarla abierta.",
  cut: "No se llega al otro equipo. Fijate que los dos estén en el mismo wifi y que allá siga abierta la pantalla. Lo que ya llegó quedó cargado.",
  silent: "El otro equipo no contesta. Fijate que tenga la última versión de la app.",
  failed:
    "Al otro equipo le falta una pista de esta canción. Allá hay que cargarla de nuevo y después traerla.",
};

/** Con esto tampoco va a entrar ninguna otra. */
export const isFull = (error: unknown) =>
  error instanceof NoRoom || (error instanceof MediaError && error.problem === "full");

/** Por qué no se pudo cargar una canción. */
export function unloaded(error: unknown): string {
  if (error instanceof NothingToPlay) {
    return "No se pudo leer ninguna pista. Si están en la nube, bajalas primero a este equipo.";
  }
  if (error instanceof CopyError) return REFUSED[error.problem];
  if (error instanceof PassError) return UNPASSED[error.problem];
  if (error instanceof DriveError) return UNREACHED[error.problem];
  if (error instanceof NoRoom) {
    return `No entra en este equipo: hacen falta unos ${error.needed} MB libres. Borrá algo y probá de nuevo.`;
  }
  if (error instanceof MediaError && error.problem === "full") {
    return "Se llenó este equipo antes de terminar. Borrá algo y probá de nuevo.";
  }
  return explain(error);
}
