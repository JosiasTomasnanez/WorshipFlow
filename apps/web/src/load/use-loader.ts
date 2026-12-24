import { useCallback, useEffect, useRef, useState } from "react";
import type { Recording } from "../song/recording";
import { include } from "../song/setlists";
import { useHeldWorkshop } from "../song/workshop";
import { type Bundle, type Chosen, collect, type Refused } from "./collect";
import { told } from "./compose";
import { type LoadProgress, loadSong } from "./load-song";
import { unloaded } from "./reasons";

/** Cómo terminó una canción. */
export interface Outcome {
  title: string;
  song: Recording | null;
  /** Qué pasó, si no se pudo. */
  problem?: string;
}

export type Loader =
  | { step: "choose" }
  | { step: "opening" }
  | { step: "loading"; at: number; of: number; now: LoadProgress }
  | { step: "done"; outcomes: readonly Outcome[]; refused: readonly Refused[] };

/** Cada cuánto se redibuja, en milisegundos. El equipo está ocupado en algo más importante. */
const PACE = 120;

const titleOf = ({ name, tracks }: Bundle) =>
  told(
    name,
    tracks.map(({ path }) => path),
  ).title;

/** Carga una canción atrás de otra, y cuenta cómo va. Si son para un repertorio, las suma. */
export function useLoader(setlist: string) {
  const [state, setState] = useState<Loader>({ step: "choose" });
  const leaving = useRef<AbortController | null>(null);
  useHeldWorkshop(state.step === "opening" || state.step === "loading");

  const abandon = useCallback(() => {
    leaving.current?.abort();
    leaving.current = null;
  }, []);
  useEffect(() => abandon, [abandon]);
  /** La limpieza lleva un par de segundos y sigue sola: si eligen otra, espera su turno. */
  const cancel = () => {
    abandon();
    setState({ step: "choose" });
  };

  const start = async (choosing: Promise<readonly Chosen[]>) => {
    abandon();
    const mine = new AbortController();
    leaving.current = mine;
    const { signal } = mine;
    let drawn = 0;
    /** Lo que llega de una carga que se dejó no se muestra. */
    const show = (next: Loader) => {
      if (leaving.current === mine) setState(next);
    };
    show({ step: "opening" });

    const outcomes: Outcome[] = [];
    let refused: readonly Refused[] = [];
    try {
      const found = await collect(await choosing);
      refused = found.refused;
      for (const [at, bundle] of found.bundles.entries()) {
        signal.throwIfAborted();
        const title = titleOf(bundle);
        const onProgress = (now: LoadProgress) => {
          const time = performance.now();
          const over = now.step === "listening" || now.tracks.every(({ part }) => part === 0);
          if (!over && time - drawn < PACE) return;
          drawn = time;
          show({ step: "loading", at, of: found.bundles.length, now });
        };
        try {
          const song = await loadSong(bundle, { onProgress, signal });
          outcomes.push({ title, song });
          // Si no se pudo, falta elegirla a mano: la canción ya está.
          if (setlist) await include(setlist, song).catch(() => {});
        } catch (error) {
          signal.throwIfAborted();
          outcomes.push({ title, song: null, problem: unloaded(error) });
        }
      }
    } catch (error) {
      if (!signal.aborted) outcomes.push({ title: "", song: null, problem: unloaded(error) });
    }
    const nothing = outcomes.length === 0 && refused.length === 0;
    show(nothing ? { step: "choose" } : { step: "done", outcomes, refused });
  };

  const again = () => setState({ step: "choose" });
  return { state, start, cancel, again };
}
