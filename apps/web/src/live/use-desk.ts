import { useEffect, useState, useSyncExternalStore } from "react";
import { leader } from "../band/leader";
import { useRelief } from "../band/use-relief";
import { type Notation, savedNotation, saveNotation } from "../song/chords";
import { type Reading, savedReading, saveReading } from "../song/reading";
import { useSteadyButtons } from "../ui/touch-button";
import { useFreeKeys } from "../ui/use-free-keys";
import { useStayPut } from "../ui/use-stay-put";
import { useWakeLock } from "../ui/use-wake-lock";
import type { Program } from "./program";
import type { Panel } from "./top-bar";

/** Lo que se puede consultar tocando el título: la lista, si es un repertorio, la canción o la banda. */
export type Tab = "list" | "song" | "band";

/** Lo que es de quien toca y no de la canción: sigue igual cuando se pasa a otra. */
export type Desk = ReturnType<typeof useDesk>;

export function useDesk(program: Program, home: boolean, first: Panel = "chart") {
  useSyncExternalStore(program.subscribe, program.version);
  const [panel, setPanel] = useState<Panel>(first);
  const [tab, setTab] = useState<Tab | null>(null);
  const [notation, setNotation] = useState<Notation>(savedNotation);
  const [reading, setReading] = useState(savedReading);
  /** Volver atrás sin querer cortaría algo. Lo sabe la canción que está en la pantalla. */
  const [held, hold] = useState(false);
  const { leave, back } = useStayPut(home && held);
  /** Este equipo, como respaldo de otro. */
  const backing = useRelief(program);
  useWakeLock(program.on);
  useFreeKeys();
  useSteadyButtons();
  useEffect(
    () => () => {
      program.close();
      leader?.host.show(null);
    },
    [program],
  );
  return {
    ...{ panel, setPanel, tab, setTab, hold, leave, back, notation, reading, backing },
    setReading(next: Reading) {
      setReading(next);
      saveReading(next);
    },
    setNotation(next: Notation) {
      setNotation(next);
      saveNotation(next);
    },
  };
}
