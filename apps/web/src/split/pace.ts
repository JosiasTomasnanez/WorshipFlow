/** Antes de esto no se sabe: recién se prenden los hilos, y la primera vez se está bajando lo que hace falta. */
const SOON = 10;
const LITTLE = 0.02;

/**
 * Cuántos segundos faltan, según lo que se avanzó desde que se empezó a escuchar. `from` es lo que ya estaba hecho de
 * antes: eso no llevó nada de tiempo.
 */
export function pace(from: number, start: number) {
  return (part: number, now: number): number | null => {
    const [advanced, seconds] = [part - from, (now - start) / 1000];
    if (seconds < SOON || advanced < LITTLE) return null;
    return ((1 - part) * seconds) / advanced;
  };
}

/** Redondeado: con más detalle, bailaría. */
export function leftText(seconds: number): string {
  if (seconds < 45) return "Falta menos de un minuto";
  const minutes = Math.round(seconds / 60);
  return minutes > 1 ? `Faltan unos ${minutes} minutos` : "Falta alrededor de un minuto";
}
