/**
 * La memoria de audio de las últimas canciones cerradas, para las próximas. El navegador puede tardar
 * muchos minutos en liberarla: pidiendo otra cada vez, un celular chico se queda sin lugar a mitad
 * del repertorio.
 *
 * Cada hilo tiene las suyas.
 */

/** Al pasar de una canción a otra hay dos abiertas a la vez. De la más grande a la más chica. */
const MOST = 2;
const kept: ArrayBufferLike[] = [];

/** Una donde entren tantos bytes, si hay. */
export function takeSpare(bytes: number): ArrayBufferLike | undefined {
  if (bytes === 0) return;
  // La más justa: la grande le puede hacer falta a la que sigue.
  const best = kept.findLastIndex(({ byteLength }) => byteLength >= bytes);
  if (best >= 0) return kept.splice(best, 1)[0];
  // Hay que pedir una más grande. Que no se junten: la más chica se suelta.
  kept.pop();
  return;
}

export function keepSpare(memory: ArrayBufferLike) {
  if (memory.byteLength === 0) return;
  kept.push(memory);
  kept.sort((one, two) => two.byteLength - one.byteLength);
  kept.splice(MOST);
}
