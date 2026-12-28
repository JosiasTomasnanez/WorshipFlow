import type { Fits } from "../ui/use-fit";

/** Un renglón de la letra. Todo se mide en veces el tamaño de la tipografía: así vale para cualquiera. */
export interface Verse {
  /** El ancho de cada palabra, con el espacio que la sigue. */
  words: readonly number[];
  /** Lo que ocupa cada vez que el renglón se dobla. */
  row: number;
  /** Lo que hay a los costados, y abajo. */
  beside: number;
  below: number;
}

/** En cuántos renglones quedan unas palabras. Si alguna no entra ni sola, en ninguno. */
export function rows(words: readonly number[], room: number): number {
  let [count, used] = [1, 0];
  for (const word of words) {
    if (word > room) return Number.POSITIVE_INFINITY;
    if (used + word > room) [count, used] = [count + 1, 0];
    used += word;
  }
  return count;
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/** Si la letra, repartida en dos mitades, entra en un lugar de estas medidas. */
export function foresee(
  halves: readonly (readonly Verse[])[],
  place: { width: number; height: number; between: number },
): Fits {
  return (size, columns) => {
    const room = (place.width - place.between * (columns - 1)) / columns / size;
    const tall = halves.map((half) =>
      sum(half.map(({ words, row, beside, below }) => rows(words, room - beside) * row + below)),
    );
    return (columns === 2 ? Math.max(...tall) : sum(tall)) * size <= place.height;
  };
}

/**
 * Mide la letra una sola vez, como esté, y con eso sabe en qué tamaños entra. Probarlos de verdad lleva
 * unas diez vueltas, y en un celu lento la letra de cada parte llegaría tarde.
 */
export function foreseeLyrics(element: HTMLElement): Fits {
  const style = getComputedStyle(element);
  const size = Number.parseFloat(style.fontSize);
  const tall = (one: Element) => one.getBoundingClientRect().height / size;
  const wide = (one: Element) => one.getBoundingClientRect().width / size;
  const halves = [...element.children].map((half) =>
    [...half.children].map((line): Verse => {
      const text = line.lastElementChild as Element;
      const words = [...text.children];
      return {
        words: words.map(wide),
        row: Math.max(0, ...words.map(tall)),
        beside: wide(line) - wide(text),
        below: tall(line) - tall(text),
      };
    }),
  );
  const padding = Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom);
  return foresee(halves, {
    width: element.clientWidth,
    height: element.clientHeight - padding,
    between: Number.parseFloat(style.columnGap) || 0,
  });
}
