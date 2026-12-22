import { type RefObject, useLayoutEffect, useRef, useState } from "react";

export interface Size {
  width: number;
  height: number;
  /** Tamaño de letra, que cambia con el tipo de pantalla. */
  font: number;
}

/**
 * El lugar que ocupa un elemento, para dibujar justo a esa medida. Si lo que tiene adentro puede
 * cambiarla, va en `content`: el navegador avisa tarde y se vería un instante con la medida anterior.
 */
export function useSize<T extends HTMLElement>(content?: unknown): [RefObject<T | null>, Size] {
  const box = useRef<T>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0, font: 16 });
  // biome-ignore lint/correctness/useExhaustiveDependencies: se vuelve a medir al cambiar lo de adentro.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      const font = Number.parseFloat(getComputedStyle(element).fontSize);
      setSize((last) =>
        last.width === width && last.height === height && last.font === font
          ? last
          : { width, height, font },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [content]);
  return [box, size];
}
