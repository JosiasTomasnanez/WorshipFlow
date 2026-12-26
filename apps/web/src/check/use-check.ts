import { useCallback, useEffect, useRef, useState } from "react";
import { openAudio } from "../audio/context";
import { explain } from "../audio/explain";
import { Player } from "../audio/player";
import { isAmple, setAmple } from "../audio/reserve";
import { cutHistory } from "../live/cuts";
import { demoSong } from "../song/demo";
import { prepareDemo } from "../song/prepare-demo";
import { useHeldWorkshop } from "../song/workshop";
import { offline } from "../ui/offline";
import { type Environment, inspect } from "./environment";
import { type Measurements, measure, timeJump, wait, waitUntilReady } from "./measure";

export const song = demoSong("short");
export const JUMPS = 10;
const STEADY_SECONDS = 12;
const CHORUS = song.sections.findIndex((section) => section.kind === "chorus");

/** Toca el coro, donde suenan todos, hasta que se le pida otra cosa. */
export function playChorus(player: Player) {
  player.jump(song.sections[CHORUS]?.start ?? 0, "now");
  // Va después: cada salto termina la repetición anterior.
  player.repeat(CHORUS);
  player.play();
}

export type CheckState =
  | { step: "intro" }
  | { step: "preparing"; done: number }
  | { step: "steady" }
  | { step: "jumping"; done: number }
  | { step: "done"; results: Measurements }
  | { step: "failed"; message: string };

/** Lleva la prueba de principio a fin. El reproductor queda abierto para las pruebas de oído. */
export function useCheck() {
  const [environment, setEnvironment] = useState<Environment | null>(null);
  const [state, setState] = useState<CheckState>({ step: "intro" });
  const player = useRef<Player | null>(null);
  const abort = useRef(new AbortController());
  // Si no, se mediría el equipo ocupado en otra cosa.
  useHeldWorkshop();

  const close = useCallback(() => {
    abort.current.abort();
    const open = player.current;
    player.current = null;
    open?.close();
    void open?.context.close();
  }, []);

  useEffect(() => {
    void inspect().then(setEnvironment);
    return close;
  }, [close]);

  const start = async () => {
    if (!environment) return;
    close();
    abort.current = new AbortController();
    const { signal } = abort.current;
    // Va antes que cualquier espera: el navegador solo deja sonar si responde a un toque.
    const context = openAudio(song.timeline.sampleRate);
    try {
      const results = await run(environment, context, signal, setState, (open) => {
        player.current = open;
      });
      setState({ step: "done", results });
    } catch (error) {
      if (signal.aborted) return;
      close();
      if (context.state !== "closed") void context.close();
      setState({ step: "failed", message: explain(error) });
    }
  };

  const amend = (extra: Pick<Measurements, "ears"> | Pick<Measurements, "locked">) =>
    setState((state) =>
      state.step === "done" ? { ...state, results: { ...state.results, ...extra } } : state,
    );

  return { environment, state, start, amend, player };
}

async function run(
  environment: Environment,
  context: AudioContext,
  signal: AbortSignal,
  report: (state: CheckState) => void,
  opened: (player: Player) => void,
): Promise<Measurements> {
  const { timeline, stems } = song;
  report({ step: "preparing", done: 0 });
  const started = performance.now();
  const files = await prepareDemo(song, {
    fresh: true,
    signal,
    onProgress: (done) => report({ step: "preparing", done }),
  });
  const audioSeconds = (stems.length * timeline.length) / timeline.sampleRate;
  const speed = audioSeconds / ((performance.now() - started) / 1000);

  const player = await Player.open({ context, timeline, files });
  if (signal.aborted) {
    player.close();
    signal.throwIfAborted();
  }
  opened(player);
  await waitUntilReady(player, signal);
  // El multitrack ya trae su click: con los dos a la vez se oiría doble.
  player.setClick(0);

  // El primer segundo no cuenta: se está acomodando.
  report({ step: "steady" });
  playChorus(player);
  await wait(1000, signal);
  const steady = await measure(player, () => wait(STEADY_SECONDS * 1000, signal));

  const jumps: number[] = [];
  const jumping = await measure(player, async () => {
    for (let done = 0; done < JUMPS; done++) {
      report({ step: "jumping", done });
      // Sin azar, así el resultado de dos equipos se puede comparar.
      const target = ((done * 0.37 + 0.11) % 0.9) * timeline.length;
      jumps.push(await timeJump(player, target, signal));
      await wait(900, signal);
    }
  });
  player.stop(1.2, true);
  const ample = isAmple();
  // Queda listo para la próxima: si repiten la prueba, ya se mide así.
  if (!ample && steady.lost + jumping.lost > 0) setAmple(true);

  return {
    // Puede haberse terminado de guardar mientras tanto.
    environment: { ...environment, offline: offline() === "yes" },
    speed,
    stems: stems.length,
    steady,
    jumping,
    jumps,
    crashes: player.crashes(),
    failedStems: player.unreadable.length,
    latency: context.outputLatency || context.baseLatency || 0,
    channels: context.destination.maxChannelCount,
    ample,
    history: cutHistory(),
  };
}
