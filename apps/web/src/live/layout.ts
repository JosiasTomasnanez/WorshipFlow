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

/**
 * Lo más angosta que puede ser una tira según el alto que tenga. Con poco, los botones van al costado de la
 * perilla; con menos todavía, de a dos. Los altos son los de `beside` y `squat`, en `styles.css`.
 */
const narrowest = (height: number) => (height < 160 ? 108 : height < 304 ? 76 : 64);
/** Lo que hay entre una tira y otra. */
const GAP = 6;
/** Cuánto asoma la primera que no entra: así se nota que hay más y que se puede deslizar. */
const PEEK = 0.4;

/** Ancho de cada tira, o nada si entran todas y se reparten el lugar. */
export function stripWidth(room: number, height: number, strips: number): number | undefined {
  const least = narrowest(height);
  if (strips * (least + GAP) - GAP <= room) return undefined;
  const whole = Math.max(1, Math.floor((room - PEEK * least) / (least + GAP)));
  return (room - whole * GAP) / (whole + PEEK);
}
