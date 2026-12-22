import { type RefObject, useLayoutEffect, useRef } from "react";

const SMALLEST = 16;
/** Cuánto tiene que agrandar la letra para que valga la pena leer en dos columnas. */
const WORTH = 1.15;

/**
 * Agranda la letra todo lo que entra en su lugar, para leerla de lejos. Con `columns` en 2 prueba
 * también en dos columnas, y elige con `data-columns`. Si ni la más chica alcanza, queda esa y el
 * lugar se puede deslizar.
 */
export function useFit<T extends HTMLElement>(
  content: unknown,
  largest: number,
  columns: 1 | 2 = 1,
): RefObject<T | null> {
  const box = useRef<T>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: se vuelve a medir al cambiar el texto.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    let gone = false;
    const fits = (size: number) => {
      element.style.fontSize = `${size}px`;
      return (
        element.scrollHeight <= element.clientHeight && element.scrollWidth <= element.clientWidth
      );
    };
    const search = (amount: number) => {
      element.dataset.columns = `${amount}`;
      if (!fits(SMALLEST)) return 0;
      let [low, high] = [SMALLEST, largest];
      while (high - low > 0.5) {
        const size = (low + high) / 2;
        if (fits(size)) low = size;
        else high = size;
      }
      return low;
    };
    const fit = () => {
      if (gone) return;
      const single = search(1);
      const double = columns === 2 ? search(2) : 0;
      const split = double > single * WORTH;
      element.dataset.columns = split ? "2" : "1";
      fits(Math.max(SMALLEST, split ? double : single));
    };
    fit();
    // La tipografía puede llegar después y ocupar otro lugar.
    void document.fonts.ready.then(fit);
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => {
      gone = true;
      observer.disconnect();
    };
  }, [content, largest, columns]);
  return box;
}
