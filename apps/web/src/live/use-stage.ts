import { useCallback, useEffect, useRef, useState } from "react";
import { openAudio } from "../audio/context";
import type { Deck } from "../audio/deck";
import { explain } from "../audio/explain";
import { Pad } from "../audio/pad";
import type { Song } from "../song/demo";
import { type Click, PLAIN, saveClick, savedClick } from "./click";
import { type Mix, savedMix, saveMix } from "./mix";
import { Stage } from "./stage";

/** Consigue las pistas y deja la canción lista. */
export type LoadDeck = (
  context: AudioContext,
  song: Song,
  onProgress: (progress: Loading) => void,
  signal: AbortSignal,
) => Promise<Deck>;

export interface Loading {
  text: string;
  /** De 0 a 1, si se sabe. */
  done?: number;
}

/** Lo que sigue abierto aunque cambie el orden de la canción: así el pad no se corta. */
interface Sound {
  context: AudioContext;
  pad: Pad;
}

/**
 * Abre la canción cuando se prende el sonido, y la vuelve a abrir si es otra. Con `fixed` se oye así, sin
 * tocar la mezcla que tengan guardada.
 */
export function useStage(song: Song, load: LoadDeck, fixed?: Mix) {
  const [sound, setSound] = useState<Sound | null>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [own, setMix] = useState<Mix>(() => fixed ?? savedMix(song));
  const mix = fixed ?? own;
  const [click, setClick] = useState<Click>(() => (fixed ? PLAIN : savedClick(song)));
  const [loading, setLoading] = useState<Loading | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const chosen = useRef({ mix, click });
  chosen.current = { mix, click };

  /** Tiene que responder a un toque: si no, el navegador no lo deja sonar. */
  const open = () => {
    if (sound) return;
    const context = openAudio(song.timeline.sampleRate);
    setSound({ context, pad: new Pad(context) });
  };

  useEffect(() => () => void sound?.context.close(), [sound]);

  useEffect(() => {
    if (!sound) return;
    const { context, pad } = sound;
    const leaving = new AbortController();
    const { signal } = leaving;
    let deck: Deck | null = null;
    const start = async () => {
      setProblem(null);
      setLoading({ text: "Cargando" });
      try {
        const next = await load(context, song, (now) => !signal.aborted && setLoading(now), signal);
        if (signal.aborted) return next.close();
        deck = next;
        // Se cayó del todo: queda el aviso, con el botón para cargarla de nuevo.
        next.onFail = (error) => {
          setProblem(explain(error));
          setSound(null);
        };
        setStage(new Stage(song, next, pad, chosen.current.mix, chosen.current.click));
      } catch (error) {
        if (signal.aborted) return;
        setProblem(explain(error));
        setSound(null);
      }
      setLoading(null);
    };
    void start();
    return () => {
      leaving.abort();
      // Suelta la memoria antes de que la próxima la necesite.
      deck?.close();
      setStage(null);
    };
  }, [sound, song, load]);

  // Una llamada o un aviso pueden dejar el audio en pausa: lo despierta el próximo toque, o el pedal.
  useEffect(() => {
    if (!stage) return;
    const wake = () => stage.wake();
    addEventListener("click", wake);
    addEventListener("keydown", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      removeEventListener("click", wake);
      removeEventListener("keydown", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [stage]);

  const mixer = useCallback(
    (next: Mix) => {
      stage?.setMix(next);
      setMix(next);
      saveMix(song, next);
    },
    [stage, song],
  );

  const clicker = useCallback(
    (next: Click) => {
      stage?.setClick(next);
      setClick(next);
      saveClick(song, next);
    },
    [stage, song],
  );

  useEffect(() => {
    if (fixed) stage?.setMix(fixed);
  }, [stage, fixed]);

  // Al cambiar de canción, la anterior todavía está un instante.
  const ready = stage?.song === song ? stage : null;
  return { stage: ready, mix, setMix: mixer, click, setClick: clicker, loading, problem, open };
}
