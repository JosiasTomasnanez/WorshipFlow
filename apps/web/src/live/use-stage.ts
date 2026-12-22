import { useCallback, useEffect, useRef, useState } from "react";
import { openAudio } from "../audio/context";
import type { Deck } from "../audio/deck";
import { explain } from "../audio/explain";
import { Pad } from "../audio/pad";
import type { Song } from "../song/demo";
import { type Channel, Stage } from "./stage";

/** Consigue las pistas y deja la canción lista. */
export type LoadDeck = (
  context: AudioContext,
  song: Song,
  onProgress: (text: string) => void,
  signal: AbortSignal,
) => Promise<Deck>;

export function useStage(song: Song, load: LoadDeck) {
  const [stage, setStage] = useState<Stage | null>(null);
  const [channels, setAll] = useState<Channel[]>([]);
  const [loading, setLoading] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const release = useRef<(() => void) | null>(null);
  const leaving = useRef(new AbortController());

  useEffect(() => {
    leaving.current = new AbortController();
    return () => {
      leaving.current.abort();
      release.current?.();
    };
  }, []);

  // Una llamada o un aviso pueden dejar el audio en pausa: el próximo toque lo despierta.
  useEffect(() => {
    if (!stage) return;
    const wake = () => stage.wake();
    addEventListener("click", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      removeEventListener("click", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [stage]);

  const open = useCallback(async () => {
    // Va antes que cualquier espera: el navegador solo deja sonar si responde a un toque.
    const context = openAudio(song.timeline.sampleRate);
    const { signal } = leaving.current;
    setProblem(null);
    setLoading("Cargando");
    try {
      const deck = await load(context, song, setLoading, signal);
      release.current = () => {
        deck.close();
        void context.close();
      };
      if (signal.aborted) return release.current();
      const ready = new Stage(song, deck, new Pad(context));
      setAll(ready.channels());
      setStage(ready);
    } catch (error) {
      void context.close();
      setProblem(explain(error));
    } finally {
      setLoading(null);
    }
  }, [song, load]);

  const setChannels = (next: Channel[]) => {
    for (const channel of next) stage?.setChannel(channel);
    setAll(next);
  };

  return { stage, channels, setChannels, loading, problem, open };
}
