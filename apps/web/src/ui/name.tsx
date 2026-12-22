import { useLayoutEffect, useRef } from "react";

/** De lo que mejor se lee de lejos a lo que peor: el tamaño de la letra, y si se parte la palabra. */
const TRIES: readonly (readonly [size: number, split: boolean])[] = [
  [1, false],
  [0.95, false],
  [0.9, false],
  [0.85, false],
  [0.8, false],
  [1, true],
  [0.75, false],
  [0.7, false],
  [0.8, true],
];

/**
 * Un nombre que se lee entero en el lugar que haya, en uno o dos renglones. Ocupa todo el ancho que
 * le den.
 */
export function Name({ children: name }: { children: string }) {
  const box = useRef<HTMLSpanElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: se vuelve a medir al cambiar el texto.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const whole = (size: number, split: boolean) => {
      element.style.fontSize = `${size}em`;
      element.toggleAttribute("data-split", split);
      const { scrollWidth, clientWidth, scrollHeight, clientHeight } = element;
      return scrollWidth <= clientWidth && scrollHeight < clientHeight * 1.3;
    };
    let width = 0;
    // Se prueba en vez de calcular: cada navegador redondea a su manera lo que mide un texto.
    const fit = () => {
      TRIES.some(([size, split]) => whole(size, split));
      width = element.clientWidth;
    };
    fit();
    // La tipografía puede llegar después y ocupar otro lugar.
    void document.fonts.ready.then(fit);
    // El alto lo cambia esto mismo: solo importa el ancho, y recién en el cuadro siguiente.
    const observer = new ResizeObserver(() => {
      if (element.clientWidth !== width) requestAnimationFrame(fit);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [name]);
  return (
    <span
      ref={box}
      lang="es"
      className="line-clamp-2 w-full min-w-0 data-split:wrap-anywhere data-split:hyphens-auto"
    >
      {name}
    </span>
  );
}
