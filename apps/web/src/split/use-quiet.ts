import { useEffect } from "react";
import { workshop } from "../song/workshop";
import { splitter } from "./splitter";

/** Mientras `busy` no se trabaja por atrás: tocando, midiendo el equipo o cargando, todo es para eso. */
export function useQuiet(busy = true) {
  useEffect(() => {
    if (!busy) return;
    const free = [workshop.hold(), splitter.hold()];
    return () => {
      for (const one of free) one();
    };
  }, [busy]);
}
