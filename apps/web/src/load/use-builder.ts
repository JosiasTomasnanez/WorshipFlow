import { useCallback, useEffect, useRef, useState } from "react";
import type { Recording } from "../song/recording";
import { include } from "../song/setlists";
import { useHeldWorkshop } from "../song/workshop";
import type { TrackProgress } from "./load-song";
import { unloaded } from "./reasons";

/** Qué se está haciendo, si no es una sola cosa, y cuánto va de todo el trabajo. */
export interface Stage {
  doing: string;
  part: number;
}

export type Builder =
  | { step: "writing"; problem?: string }
  | { step: "building"; tracks: readonly TrackProgress[]; stage?: Stage | undefined }
  | { step: "done"; song: Recording };

/** Hace las pistas de una canción con lo que se eligió, y la deja guardada. */
type Build<Written> = (
  written: Written,
  options: {
    onProgress(tracks: readonly TrackProgress[], stage?: Stage): void;
    signal: AbortSignal;
    before?: Recording | undefined;
  },
) => Promise<Recording>;

/** Cada cuánto se redibuja, en milisegundos. El equipo está ocupado en algo más importante. */
const PACE = 120;

/** Arma una canción sin salir de la pantalla, y cuenta cómo va. Si es para un repertorio, la suma. */
export function useBuilder<Written>(setlist: string, build: Build<Written>) {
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
    const onProgress = (tracks: readonly TrackProgress[], stage?: Stage) => {
      const time = performance.now();
      const fresh = tracks.every(({ part }) => part === 0 || part === 1);
      if (!fresh && time - drawn < PACE) return;
      drawn = time;
      show({ step: "building", tracks, stage });
    };
    show({ step: "building", tracks: [] });
    try {
      const song = await build(written, { onProgress, signal: mine.signal, before });
      // Si no se pudo, falta elegirla a mano: la canción ya está.
      if (setlist) await include(setlist, song).catch(() => {});
      show({ step: "done", song });
    } catch (error) {
      if (!mine.signal.aborted) show({ step: "writing", problem: unloaded(error) });
    }
  };
  return { state, start, cancel };
}
