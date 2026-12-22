import { useEffect } from "react";

/** Mientras `active`, volver atrás o cerrar sin querer no corta la música. */
export function useStayPut(active: boolean) {
  useEffect(() => {
    if (!active) return;
    // Una entrada de más en el historial: "volver" la gasta y se queda en la misma pantalla.
    const hold = () => history.pushState(null, "", location.href);
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    hold();
    addEventListener("popstate", hold);
    addEventListener("beforeunload", warn);
    return () => {
      removeEventListener("popstate", hold);
      removeEventListener("beforeunload", warn);
    };
  }, [active]);
}
