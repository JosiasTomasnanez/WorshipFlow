import { type RefObject, useLayoutEffect, useRef, useState } from "react";

export interface Size {
  width: number;
  height: number;
  /** Tamaño de letra, que cambia con el tipo de pantalla. */
  font: number;
}

/** El lugar que ocupa un elemento, para dibujar justo a esa medida. */
export function useSize<T extends HTMLElement>(): [RefObject<T | null>, Size] {
  const box = useRef<T>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0, font: 16 });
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
  }, []);
  return [box, size];
}
