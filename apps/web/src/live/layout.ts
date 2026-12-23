/** Cuentas para que todo entre en la pantalla, sea cual sea la canción. */

/** Reparte en las menos filas posibles, sin cambiar el orden y lo más parejas que se pueda. */
export function split(sizes: readonly number[], room: number): number[][] {
  const pack = (limit: number) => {
    const rows: number[][] = [];
    let used = Number.POSITIVE_INFINITY;
    sizes.forEach((size, index) => {
      if (used + size > limit) {
        rows.push([]);
        used = 0;
      }
      rows.at(-1)?.push(index);
      used += size;
    });
    return rows;
  };
  const fewest = pack(room).length;
  // Se achica la fila hasta justo antes de que haga falta una más.
  let [low, high] = [0, room];
  while (high - low > 1) {
    const middle = (low + high) / 2;
    if (pack(middle).length > fewest) low = middle;
    else high = middle;
  }
  return pack(high);
}

/** Con menos alto que esto, los botones de una tira van al costado de la perilla. Igual que `beside`. */
export const BESIDE = 304;
/** Lo más angosta que puede ser una tira, sola o con los botones al costado, y lo que hay entre una y otra. */
const NARROWEST = 64;
const NARROWEST_BESIDE = 76;
const GAP = 6;
/** Cuánto asoma la primera que no entra: así se nota que hay más y que se puede deslizar. */
const PEEK = 0.4;

/** Ancho de cada tira, o nada si entran todas y se reparten el lugar. */
export function stripWidth(room: number, strips: number, beside = false): number | undefined {
  const least = beside ? NARROWEST_BESIDE : NARROWEST;
  if (strips * (least + GAP) - GAP <= room) return undefined;
  const whole = Math.max(1, Math.floor((room - PEEK * least) / (least + GAP)));
  return (room - whole * GAP) / (whole + PEEK);
}
