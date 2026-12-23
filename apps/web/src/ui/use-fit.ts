import { type RefObject, useLayoutEffect, useRef } from "react";
import { onLateFonts } from "./fonts";

const SMALLEST = 16;
/** Cuánto tiene que agrandar la letra para que valga la pena leer en dos columnas. */
const WORTH = 1.15;
/** Lo más angosta que puede ser cada una, en letras M: con menos, quedan renglones de una palabra. */
const NARROWEST = 9;

type Columns = 1 | 2;
/** Si el contenido entraría con ese tamaño de letra, en píxeles. */
export type Fits = (size: number, columns: Columns) => boolean;

/**
 * Lo que se encontró para cada texto y cada lugar. Las partes de una canción vuelven, y medir es lo que
 * más tarda al pasar de una a otra.
 */
const found = new Map<string, readonly [size: number, columns: Columns]>();
const MOST = 200;

export interface FitOptions {
  /** Tamaño máximo, en píxeles. */
  largest: number;
  /** Con 2 prueba también en dos columnas, y elige con `data-columns`. */
  columns?: Columns;
  /** Una cuenta que se adelanta a lo que va a pasar, para no tener que probar cada tamaño. */
  foresee?: (element: HTMLElement) => Fits;
}

/**
 * Agranda la letra todo lo que entra en su lugar, para leerla de lejos. Si ni la más chica alcanza,
 * queda esa y el lugar se puede deslizar.
 */
export function useFit<T extends HTMLElement>(
  content: unknown,
  { largest, columns = 1, foresee }: FitOptions,
): RefObject<T | null> {
  const box = useRef<T>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: se vuelve a medir al cambiar el texto.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    let gone = false;
    let place = "";
    const measure = () => `${element.clientWidth} ${element.clientHeight}`;
    const show = (size: number, amount: Columns) => {
      element.dataset.columns = `${amount}`;
      element.style.fontSize = `${size}px`;
    };
    const tried: Fits = (size, amount) => {
      show(size, amount);
      return (
        element.scrollHeight <= element.clientHeight && element.scrollWidth <= element.clientWidth
      );
    };
    const choose = () => {
      const fits = foresee?.(element) ?? tried;
      const single = biggest((size) => fits(size, 1), SMALLEST, largest);
      const wide = Math.max(SMALLEST, single * WORTH);
      const most = Math.min(largest, element.clientWidth / 2 / NARROWEST);
      const double = columns === 2 ? biggest((size) => fits(size, 2), wide, most) : 0;
      const amount = double ? 2 : 1;
      let size = Math.max(SMALLEST, double || single);
      // La cuenta puede errar por lo que redondea cada navegador: lo que vale es lo que se ve.
      while (!tried(size, amount) && size > SMALLEST) size = Math.max(SMALLEST, size - 0.5);
      return [size, amount] as const;
    };
    const fit = () => {
      if (gone) return;
      place = measure();
      const key = `${place} ${largest} ${columns} ${element.textContent}`;
      const choice = found.get(key) ?? choose();
      if (found.size >= MOST) found.clear();
      found.set(key, choice);
      show(...choice);
    };
    fit();
    onLateFonts(() => {
      found.clear();
      fit();
    });
    const observer = new ResizeObserver(() => {
      if (measure() !== place) fit();
    });
    observer.observe(element);
    return () => {
      gone = true;
      observer.disconnect();
    };
  }, [content, largest, columns]);
  return box;
}

/** El tamaño más grande con el que entra, o 0 si no entra ni con `smallest`. */
function biggest(fits: (size: number) => boolean, smallest: number, largest: number): number {
  if (smallest > largest || !fits(smallest)) return 0;
  let [low, high] = [smallest, largest];
  while (high - low > 0.5) {
    const size = (low + high) / 2;
    if (fits(size)) low = size;
    else high = size;
  }
  return low;
}
