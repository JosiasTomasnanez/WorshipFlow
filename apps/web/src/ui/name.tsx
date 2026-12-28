import { useLayoutEffect, useRef } from "react";
import { onLateFonts } from "./fonts";

/** El tamaño de la letra, y qué se puede partir para pasar al segundo renglón. */
type Try = readonly [size: number, wrap: "nothing" | "words" | "letters"];

/** De lo que mejor se lee de lejos a lo que peor. */
const TRIES: readonly Try[] = [
  [1, "words"],
  [0.95, "words"],
  [0.9, "words"],
  [0.85, "words"],
  [0.8, "words"],
  [1, "letters"],
  [0.75, "words"],
  [0.7, "words"],
  [0.8, "letters"],
];

/** En un título, mejor en un renglón aunque sea un poco más chico. */
const TITLE: readonly Try[] = [
  [1, "nothing"],
  [0.92, "nothing"],
  [0.84, "nothing"],
  [0.76, "nothing"],
  [0.9, "words"],
  [0.8, "words"],
  [0.7, "words"],
  [0.68, "nothing"],
  [0.6, "nothing"],
  [0.6, "words"],
  [0.8, "letters"],
  [0.7, "letters"],
  [0.6, "letters"],
];

/** Se lee entero en uno o dos renglones, y no se sale de donde está. */
function whole(element: HTMLElement) {
  const { scrollWidth, clientWidth, scrollHeight, clientHeight, parentElement } = element;
  const room = parentElement?.clientHeight ?? clientHeight;
  return (
    scrollWidth <= clientWidth && scrollHeight < clientHeight * 1.3 && clientHeight <= room + 1
  );
}

const waiting = new Map<HTMLElement, readonly Try[]>();

/**
 * Los nombres que aparecen juntos se miden juntos: primero se cambian todos y después se miran. De a uno,
 * el navegador tendría que acomodar la pantalla de nuevo para cada nombre.
 */
function fit(element: HTMLElement, tries: readonly Try[]) {
  if (waiting.size === 0) queueMicrotask(fitAll);
  waiting.set(element, tries);
}

/** Se prueba en vez de calcular: cada navegador redondea a su manera lo que mide un texto. */
function fitAll() {
  let left = [...waiting];
  waiting.clear();
  for (let turn = 0; left.length > 0; turn++) {
    for (const [element, tries] of left) {
      const [size, wrap] = tries[turn] as Try;
      element.style.fontSize = `${size}em`;
      element.dataset.wrap = wrap;
    }
    left = left.filter(([element, tries]) => turn + 1 < tries.length && !whole(element));
  }
}

interface NameProps {
  children: string;
  title?: boolean;
  /** Ocupa solo lo que mide, para que lo que venga después le quede al lado. Va adentro de un `header`. */
  snug?: boolean;
  className?: string;
}

/**
 * Un nombre que se lee entero en el lugar que haya, en uno o dos renglones. Ocupa todo el ancho que
 * le den.
 */
export function Name({ children: name, title = false, snug = false, className = "" }: NameProps) {
  const box = useRef<HTMLSpanElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: se vuelve a medir al cambiar el texto.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const tries = title ? TITLE : TRIES;
    // Si ocupa lo que mide, su propio ancho no dice cuánto lugar hay.
    const place = (snug && element.closest("header")) || element;
    let width = place.clientWidth;
    fit(element, tries);
    onLateFonts(() => fit(element, tries));
    // El alto lo cambia esto mismo: solo importa el ancho, y recién en el cuadro siguiente.
    const observer = new ResizeObserver(() => {
      if (place.clientWidth === width) return;
      width = place.clientWidth;
      requestAnimationFrame(() => fit(element, tries));
    });
    observer.observe(place);
    return () => observer.disconnect();
  }, [name, title, snug]);
  return (
    <span
      ref={box}
      lang="es"
      className={`line-clamp-2 min-w-0 ${snug ? "" : "w-full"} data-[wrap=letters]:wrap-anywhere data-[wrap=letters]:hyphens-auto data-[wrap=nothing]:whitespace-nowrap ${className}`}
    >
      {name}
    </span>
  );
}
