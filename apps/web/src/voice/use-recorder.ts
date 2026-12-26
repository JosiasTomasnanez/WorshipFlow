import { useCallback, useEffect, useRef, useState } from "react";
import { Catcher, loudness } from "./catcher";
import { type Mic, MicError, type MicProblem, openMic } from "./mic";
import type { Wording } from "./names";
import { ownWords, RATE, toInt16, wave } from "./own";
import { settle } from "./settle";

/** Lo que conviene cambiar para que salga bien. */
export type Hint = "silent" | "noisy" | "long";

export interface Recorder {
  step: "opening" | "listening";
  /** Cuál hay que decir. */
  at: number;
  hint: Hint | null;
  /** Está escuchando a alguien hablar. */
  hearing: boolean;
  problem: MicProblem | "full" | null;
}

/** Sin oír nada durante este rato, en segundos, algo pasa. */
const PATIENCE = 7;
/** Al empezar se oye el golpe del dedo en la pantalla. */
const SETTLING = 0.35;

/** La pasa a la frecuencia con la que se guarda, y la acomoda. */
async function prepared(said: Float32Array, rate: number): Promise<Int16Array> {
  const converter = new OfflineAudioContext(1, 1, RATE);
  const converted = await converter.decodeAudioData(wave(toInt16(said), rate));
  return toInt16(settle(converted.getChannelData(0), RATE));
}

/**
 * Va pidiendo las palabras de a una y las guarda, sin tener que tocar nada. Después de la última llama a `onDone`.
 * `onLevel` es para el medidor.
 */
export function useRecorder(
  words: readonly Wording[],
  onDone: () => void,
  onLevel: (level: number) => void,
) {
  const [state, setState] = useState<Recorder>({
    step: "opening",
    at: 0,
    hint: null,
    hearing: false,
    problem: null,
  });
  /** Lo que mira el micrófono, que no espera a que se pinte la pantalla. */
  const now = useRef({ at: 0, heard: 0, noisy: false, saving: false });
  const latest = useRef({ words, onDone, onLevel });
  latest.current = { words, onDone, onLevel };

  const go = useCallback((at: number) => {
    now.current = { at, heard: 0, noisy: false, saving: false };
    if (at >= latest.current.words.length) latest.current.onDone();
    else setState((state) => ({ ...state, at, hint: null, hearing: false }));
  }, []);

  useEffect(() => {
    let mic: Mic | null = null;
    let gone = false;
    let catcher: Catcher | null = null;
    let skipped = 0;
    const fail = (problem: Recorder["problem"]) => {
      mic?.close();
      if (!gone) setState((state) => ({ ...state, hearing: false, problem }));
    };
    const hint = (hint: Hint) => {
      now.current.heard = 0;
      setState((state) => ({ ...state, hint, hearing: false }));
    };
    const keep = async (said: Float32Array, rate: number) => {
      const { at } = now.current;
      const word = latest.current.words[at];
      if (!word) return;
      now.current.saving = true;
      try {
        await ownWords.put({ id: word.key, samples: await prepared(said, rate) });
        if (!gone) go(at + 1);
      } catch {
        fail("full");
      }
    };
    const onSound = (samples: Float32Array) => {
      const rate = mic?.sampleRate;
      if (!rate || gone) return;
      latest.current.onLevel(loudness(samples, rate));
      const { at, saving, noisy } = now.current;
      if (saving || at >= latest.current.words.length) return;
      if (skipped < SETTLING * rate) {
        skipped += samples.length;
        return;
      }
      catcher ??= new Catcher(rate);
      const before = catcher.hearing;
      const caught = catcher.hear(samples);
      if (caught && "problem" in caught) return hint("long");
      if (caught) {
        // La segunda vez se la acepta: puede no haber un lugar más silencioso.
        if (caught.noisy && !noisy) {
          now.current.noisy = true;
          return hint("noisy");
        }
        void keep(caught.said, rate);
        return;
      }
      if (catcher.hearing !== before) {
        setState((state) => ({ ...state, hearing: !before, hint: before ? state.hint : null }));
      }
      now.current.heard = catcher.hearing ? 0 : now.current.heard + samples.length / rate;
      if (now.current.heard > PATIENCE) hint("silent");
    };
    openMic({ onSound, onLost: () => fail("busy") }).then(
      (opened) => {
        mic = opened;
        if (gone) mic.close();
        else setState((state) => ({ ...state, step: "listening" }));
      },
      (error) => fail(error instanceof MicError ? error.problem : "busy"),
    );
    return () => {
      gone = true;
      mic?.close();
    };
  }, [go]);

  return { ...state, go };
}
