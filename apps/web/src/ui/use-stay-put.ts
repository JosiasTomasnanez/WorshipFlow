import { useEffect, useRef } from "react";
import { shell } from "./shell";

/** Lo que se espera, en milisegundos, a que el navegador vuelva atrás. No avisa si no puede. */
const NO_ANSWER = 300;

/** Ya se pasó de una pantalla a otra. Si no, lo que hay atrás puede ser otra página, que no es de la app. */
let moved = false;
globalThis.addEventListener?.("hashchange", () => {
  moved = true;
});

/**
 * Mientras `active`, volver atrás o cerrar sin querer no saca de la pantalla ni corta la música.
 * Devuelve cómo salir a propósito: a otra pantalla, o a la que estaba antes.
 */
export function useStayPut(active: boolean) {
  const leaving = useRef(false);
  useEffect(() => {
    const here = location.href;
    // Una entrada de más en el historial: «atrás» la gasta y se queda en la misma pantalla.
    const hold = () => {
      if (!history.state?.held) history.pushState({ held: true }, "", here);
    };
    const onMove = () => {
      if (leaving.current) return;
      if (active) hold();
      // Ya no hay nada que cuidar: que la de más no pida un «atrás» de más.
      else if (location.href === here) history.back();
    };
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    if (active) {
      hold();
      addEventListener("beforeunload", warn);
    }
    shell?.hold(active);
    addEventListener("popstate", onMove);
    return () => {
      removeEventListener("popstate", onMove);
      removeEventListener("beforeunload", warn);
      shell?.hold(false);
    };
  }, [active]);
  return {
    leave(to = "#inicio") {
      leaving.current = true;
      // La de más no tiene que quedar en el medio: con «atrás» se volvería a esta pantalla dos veces.
      if (history.state?.held) location.replace(to);
      else location.hash = to;
    },
    /** Si se entró directo no hay una de antes, y se va a `otherwise`. */
    back(otherwise = "#inicio") {
      // Con dos toques seguidos se volvería dos pantallas.
      if (leaving.current) return;
      leaving.current = true;
      if (!moved) return location.replace(otherwise);
      const stuck = setTimeout(() => location.replace(otherwise), NO_ANSWER);
      // Mirar la dirección no alcanza: de la otra pantalla ya pueden haber vuelto a entrar a esta.
      addEventListener("popstate", () => clearTimeout(stuck), { once: true });
      history.go(history.state?.held ? -2 : -1);
    },
  };
}
