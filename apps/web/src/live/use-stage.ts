import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { leader } from "../band/leader";
import type { Song } from "../song/demo";
import { useFrame } from "../ui/use-frame";
import { type Click, PLAIN, saveClick, savedClick } from "./click";
import { type Mix, savedMix, saveMix } from "./mix";
import type { LoadDeck } from "./opened";
import { NO_PAD, type PadPlan, savedPadPlan, savePadPlan } from "./pad-plan";
import { Program } from "./program";

interface StageOptions {
  /** Se oye así, sin tocar la mezcla que tengan guardada. */
  fixed?: Mix;
  /** Con qué mezcla se empieza, si es para ensayar. Lo que se mueva no se guarda. */
  start?: ((song: Song) => Mix) | undefined;
  /** La lista de la que es parte. Sin ella, se toca sola. */
  program?: Program | undefined;
  /** A qué hora empieza, en el código de tiempo. Sin esto, no lo manda. */
  hour?: number | undefined;
}

/** Abre la canción cuando se prende el sonido, y la vuelve a abrir si es otra. */
export function useStage(song: Song, load: LoadDeck, options: StageOptions = {}) {
  const { fixed, start, program: list, hour } = options;
  const [alone] = useState(() => new Program());
  const program = list ?? alone;
  useSyncExternalStore(program.subscribe, program.version);
  const [own, setMix] = useState<Mix>(() => fixed ?? (start ?? savedMix)(song));
  const mix = fixed ?? own;
  const [click, setClick] = useState<Click>(() => (fixed ? PLAIN : savedClick(song)));
  const [padPlan, setPadPlan] = useState<PadPlan>(() => (fixed ? NO_PAD : savedPadPlan(song)));
  const chosen = useRef({ mix, click, padPlan, hour });
  chosen.current = { mix, click, padPlan, hour };

  useEffect(() => program.perform(song, load, () => chosen.current), [program, song, load]);
  useEffect(() => () => alone.close(), [alone]);
  // Al cambiar de versión, la de antes todavía está un instante: de esta no se sabe nada.
  const { stage = null, loading = null, problem = null } = program.opened(song) ?? {};

  const tick = useCallback(() => {
    program.tick();
    leader?.tick();
  }, [program]);
  useFrame(tick);
  // Con otra app adelante la pantalla no se dibuja, y lo que va solo tiene que pasar igual.
  useEffect(() => {
    if (!stage) return;
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [tick, stage]);

  // Una llamada o un aviso pueden dejar el audio en pausa: lo despierta el próximo toque, o el pedal.
  useEffect(() => {
    if (!stage) return;
    const wake = () => program.wake();
    addEventListener("click", wake);
    addEventListener("keydown", wake);
    document.addEventListener("visibilitychange", wake);
    return () => {
      removeEventListener("click", wake);
      removeEventListener("keydown", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [program, stage]);

  /** La de este instante, sin esperar a que se dibuje. */
  const mixNow = useCallback(() => chosen.current.mix, []);
  const mixer = useCallback(
    (next: Mix) => {
      chosen.current = { ...chosen.current, mix: next };
      stage?.setMix(next);
      setMix(next);
      if (!start) saveMix(song, next);
      program.refresh();
    },
    [program, stage, song, start],
  );

  const clicker = useCallback(
    (next: Click) => {
      stage?.setClick(next);
      setClick(next);
      saveClick(song, next);
      program.refresh();
    },
    [program, stage, song],
  );

  const padPlanner = useCallback(
    (next: PadPlan) => {
      stage?.setPadPlan(next);
      setPadPlan(next);
      savePadPlan(song, next);
    },
    [stage, song],
  );

  useEffect(() => {
    if (fixed) stage?.setMix(fixed);
  }, [stage, fixed]);

  /** Tiene que responder a un toque: si no, el navegador no lo deja sonar. */
  const open = () => program.open();
  return {
    ...{ stage, loading, problem, open },
    ...{ mix, mixNow, setMix: mixer, click, setClick: clicker, padPlan, setPadPlan: padPlanner },
  };
}
