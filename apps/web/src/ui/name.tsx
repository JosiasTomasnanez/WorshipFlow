import { useLayoutEffect, useRef } from "react";

interface NameProps {
  children: string;
  className?: string;
}

/**
 * Un nombre que se lee entero en el lugar que haya, en uno o dos renglones. Si no entra se achica un
 * poco; si hace falta mucho, se parte la palabra, que de lejos se lee mejor que una letra chiquita.
 */
export function Name({ children: name, className = "" }: NameProps) {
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
    const fit = () => {
      if (whole(1, false)) return;
      const room = (0.99 * element.clientWidth) / element.scrollWidth;
      if (room > 0.8 && whole(room, false)) return;
      if (whole(1, true)) return;
      if (room > 0.7 && whole(room, false)) return;
      whole(0.8, true);
    };
    fit();
    // La tipografía puede llegar después y ocupar otro lugar.
    void document.fonts.ready.then(fit);
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    return () => observer.disconnect();
  }, [name]);
  return (
    <span
      ref={box}
      lang="es"
      className={`line-clamp-2 min-w-0 data-split:wrap-anywhere data-split:hyphens-auto ${className}`}
    >
      {name}
    </span>
  );
}
