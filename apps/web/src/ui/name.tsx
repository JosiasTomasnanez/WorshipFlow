import { useLayoutEffect, useRef } from "react";
import { onLateFonts } from "./fonts";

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

const whole = ({ scrollWidth, clientWidth, scrollHeight, clientHeight }: HTMLElement) =>
  scrollWidth <= clientWidth && scrollHeight < clientHeight * 1.3;

const waiting = new Set<HTMLElement>();

/**
 * Los nombres que aparecen juntos se miden juntos: primero se cambian todos y después se miran. De a uno,
 * el navegador tendría que acomodar la pantalla de nuevo para cada nombre.
 */
function fit(element: HTMLElement) {
  if (waiting.size === 0) queueMicrotask(fitAll);
  waiting.add(element);
}

/** Se prueba en vez de calcular: cada navegador redondea a su manera lo que mide un texto. */
function fitAll() {
  let left = [...waiting];
  waiting.clear();
  for (const [size, split] of TRIES) {
    for (const element of left) {
      element.style.fontSize = `${size}em`;
      element.toggleAttribute("data-split", split);
    }
    left = left.filter((element) => !whole(element));
    if (left.length === 0) return;
  }
}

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
    let width = element.clientWidth;
    fit(element);
    onLateFonts(() => fit(element));
    // El alto lo cambia esto mismo: solo importa el ancho, y recién en el cuadro siguiente.
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return;
      width = element.clientWidth;
      requestAnimationFrame(() => fit(element));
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
