import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react";

export interface Size {
  width: number;
  height: number;
  /** Tamaño de letra, que cambia con el tipo de pantalla. */
  font: number;
}

/**
 * El lugar que ocupa un elemento, para dibujar justo a esa medida. Si lo que tiene adentro puede
 * cambiarla, va en `content`: el navegador avisa tarde y se vería un instante con la medida anterior. Si es
 * la medida la que cambia lo de adentro, y eso la vuelve a cambiar, se mide otra vez con lo tercero que da.
 */
export function useSize<T extends HTMLElement>(
  content?: unknown,
): [box: RefObject<T | null>, size: Size, measure: () => void] {
  const box = useRef<T>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0, font: 16 });
  const measure = useCallback(() => {
    if (!box.current) return;
    const { clientWidth: width, clientHeight: height } = box.current;
    const font = Number.parseFloat(getComputedStyle(box.current).fontSize);
    setSize((last) =>
      last.width === width && last.height === height && last.font === font
        ? last
        : { width, height, font },
    );
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: se vuelve a medir al cambiar lo de adentro.
  useLayoutEffect(() => {
    if (!box.current) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [content, measure]);
  return [box, size, measure];
}
