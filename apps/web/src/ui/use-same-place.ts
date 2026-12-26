import { useLayoutEffect } from "react";

/** Por dónde iba cada pantalla, mientras la app siga abierta. */
const places = new Map<string, number>();

/**
 * Al volver a una pantalla que se desliza, sigue por donde iba, y a una recién abierta se entra por arriba. El
 * navegador no puede solo: cuando vuelve, lo que había en la lista todavía no llegó.
 *
 * Cada vez que se abre una es otra, aunque sea la misma canción: se la reconoce por su lugar en el historial.
 * Con `name` es siempre la misma, se llegue como se llegue.
 */
export function useSamePlace(name?: string) {
  useLayoutEffect(() => {
    const place: string = name ?? history.state?.place ?? String(Math.random());
    if (!name && history.state?.place !== place) {
      history.replaceState({ ...history.state, place }, "");
    }
    scrollTo(0, places.get(place) ?? 0);
    return () => {
      places.set(place, scrollY);
    };
  }, [name]);
}
