import { useEffect, useRef } from "react";
import { shell } from "./shell";

/**
 * Mientras `active`, volver atrás o cerrar sin querer no saca de la pantalla ni corta la música.
 * Devuelve cómo salir a propósito.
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
  return () => {
    leaving.current = true;
    location.hash = "#inicio";
  };
}
