import { useCallback, useEffect, useRef, useState } from "react";
import { clashing, restoreSetlist, restoreSong, standing } from "../copy/restore";
import { library } from "../song/library";
import type { Recording } from "../song/recording";
import type { Setlist } from "../song/setlist";
import { include, setlists } from "../song/setlists";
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
  /** No hizo falta copiarla, o eligieron dejar la que estaba. */
  kept?: boolean;
}

export type Loader =
  | { step: "choose" }
  | { step: "opening" }
  /** Lo que trajeron ya está en este equipo, pero distinto. Hay que elegir con cuál se quedan. */
  | { step: "asking"; names: readonly string[]; answer: (replace: boolean) => void }
  | { step: "loading"; at: number; of: number; now: LoadProgress }
  | {
      step: "done";
      outcomes: readonly Outcome[];
      refused: readonly Refused[];
      /** Los repertorios que vinieron con las canciones. */
      setlists: readonly Setlist[];
    };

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
    const brought: Setlist[] = [];
    let refused: readonly Refused[] = [];
    let of = 0;
    const follow = (now: LoadProgress) => {
      const time = performance.now();
      const over = now.step === "listening" || now.tracks.every(({ part }) => part === 0);
      if (!over && time - drawn < PACE) return;
      drawn = time;
      show({ step: "loading", at: outcomes.length, of, now });
    };
    const attempt = async (title: string, work: () => Promise<Omit<Outcome, "title">>) => {
      signal.throwIfAborted();
      try {
        const outcome = await work();
        outcomes.push({ title, ...outcome });
        // Si no se pudo, falta elegirla a mano: la canción ya está.
        if (setlist && outcome.song) await include(setlist, outcome.song).catch(() => {});
      } catch (error) {
        signal.throwIfAborted();
        outcomes.push({ title, song: null, problem: unloaded(error) });
      }
    };
    /** Si prefieren lo que ya estaba, no se toca nada de eso. */
    const ask = (names: readonly string[]) =>
      new Promise<boolean>((answer, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        show({ step: "asking", names, answer });
      });
    try {
      const { bundles, copies, ...found } = await collect(await choosing);
      refused = found.refused;
      of = bundles.length + copies.reduce((sum, { songs }) => sum + songs.length, 0);
      const clashes = await clashing(copies, new Date());
      const replace = clashes.length > 0 && (await ask(clashes));
      if (clashes.length > 0) show({ step: "opening" });

      for (const copy of copies) {
        for (const song of copy.songs) {
          const { title, id, tracks } = song.recording;
          await attempt(title, async () => {
            const here = await standing(song, copy);
            if (here === "same" || (here === "different" && !replace)) {
              return { song: await library.find(id), kept: true };
            }
            const onProgress = (parts: readonly number[]) =>
              follow({
                title,
                step: "copying",
                tracks: tracks.map(({ name }, index) => ({ name, part: parts[index] ?? 0 })),
              });
            return { song: await restoreSong(song, copy, { onProgress, signal }) };
          });
        }
        for (const one of copy.setlists) {
          signal.throwIfAborted();
          const here = await setlists.find(one.id);
          if (!here || replace) await restoreSetlist(one);
          brought.push(here && !replace ? here : one);
        }
      }
      for (const bundle of bundles) {
        await attempt(titleOf(bundle), async () => ({
          song: await loadSong(bundle, { onProgress: follow, signal }),
        }));
      }
    } catch (error) {
      if (!signal.aborted) outcomes.push({ title: "", song: null, problem: unloaded(error) });
    }
    const nothing = outcomes.length + refused.length + brought.length === 0;
    show(nothing ? { step: "choose" } : { step: "done", outcomes, refused, setlists: brought });
  };

  const again = () => setState({ step: "choose" });
  return { state, start, cancel, again };
}
