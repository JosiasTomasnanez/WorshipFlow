import { useEffect, useRef, useState } from "react";
import { hearSaved } from "../load/naming";
import { type Recording, understood } from "../song/recording";
import type { Edit } from "./use-recording";

export type Naming =
  | { step: "idle" }
  /** Cuánto va, de 0 a 1. */
  | { step: "working"; part: number }
  /** A cuántas les puso nombre. */
  | { step: "done"; found: number }
  | { step: "failed" };

const unknown = ({ spoken }: Recording) => spoken.filter(({ name }) => name === null).length;

/** Que la app escuche la voz guía y les ponga nombre a las partes que no tienen. */
export function useNaming(recording: Recording, edit: Edit) {
  const [state, setState] = useState<Naming>({ step: "idle" });
  const leaving = useRef<AbortController | null>(null);
  useEffect(() => () => leaving.current?.abort(), []);

  const start = async () => {
    const mine = new AbortController();
    leaving.current?.abort();
    leaving.current = mine;
    const { signal } = mine;
    const show = (next: Naming) => {
      if (!signal.aborted) setState(next);
    };
    show({ step: "working", part: 0 });
    try {
      const names = await hearSaved(recording, {
        signal,
        onProgress: (part) => show({ step: "working", part }),
      });
      if (signal.aborted) return;
      let found = 0;
      // Mientras tanto pudieron nombrar alguna a mano: esa queda como está.
      edit((now) => {
        const next = understood(now, names);
        found = unknown(now) - unknown(next);
        return next;
      });
      show({ step: "done", found });
    } catch (error) {
      if (signal.aborted) return;
      console.info("No se pudo escuchar la voz guía.", error);
      show({ step: "failed" });
    }
  };
  const cancel = () => {
    leaving.current?.abort();
    setState({ step: "idle" });
  };
  return { state, start, cancel };
}
