import { useCallback, useEffect, useRef, useState } from "react";
import type { TrackProgress } from "../load/load-song";
import { unloaded } from "../load/reasons";
import type { Recording } from "../song/recording";
import { include } from "../song/setlists";
import { useHeldWorkshop } from "../song/workshop";
import { buildSong, type Written } from "./build-song";

export type Builder =
  | { step: "writing"; problem?: string }
  | { step: "building"; tracks: readonly TrackProgress[] }
  | { step: "done"; song: Recording };

/** Cada cuánto se redibuja, en milisegundos. El equipo está ocupado en algo más importante. */
const PACE = 120;

/** Hace que la banda toque lo que se escribió, y cuenta cómo va. Si es para un repertorio, la suma. */
export function useBuilder(setlist: string) {
  const [state, setState] = useState<Builder>({ step: "writing" });
  const leaving = useRef<AbortController | null>(null);
  useHeldWorkshop(state.step === "building");

  const abandon = useCallback(() => {
    leaving.current?.abort();
    leaving.current = null;
  }, []);
  useEffect(() => abandon, [abandon]);
  const cancel = () => {
    abandon();
    setState({ step: "writing" });
  };

  const start = async (written: Written, before?: Recording) => {
    abandon();
    const mine = new AbortController();
    leaving.current = mine;
    const show = (next: Builder) => {
      if (leaving.current === mine) setState(next);
    };
    let drawn = 0;
    const onProgress = (tracks: readonly TrackProgress[]) => {
      const time = performance.now();
      const fresh = tracks.every(({ part }) => part === 0 || part === 1);
      if (!fresh && time - drawn < PACE) return;
      drawn = time;
      show({ step: "building", tracks });
    };
    show({ step: "building", tracks: [] });
    try {
      const song = await buildSong(written, { onProgress, signal: mine.signal, before });
      // Si no se pudo, falta elegirla a mano: la canción ya está.
      if (setlist) await include(setlist, song).catch(() => {});
      show({ step: "done", song });
    } catch (error) {
      if (!mine.signal.aborted) show({ step: "writing", problem: unloaded(error) });
    }
  };
  return { state, start, cancel };
}
