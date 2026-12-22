import { type RefObject, useLayoutEffect, useRef } from "react";

const SMALLEST = 17;

/**
 * Agranda la letra todo lo que entra en su lugar, para leerla de lejos. Si ni la más chica alcanza,
 * queda esa y el lugar se puede deslizar.
 */
export function useFit<T extends HTMLElement>(
  content: unknown,
  largest: number,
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
    const fit = () => {
      if (gone) return;
      let [low, high] = [SMALLEST, largest];
      while (high - low > 0.5) {
        const size = (low + high) / 2;
        if (fits(size)) low = size;
        else high = size;
      }
      fits(low);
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
  }, [content, largest]);
  return box;
}
