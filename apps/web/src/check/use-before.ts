import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { isSpread, outputs } from "../audio/outputs";
import { isComplete } from "../audio/storage";
import { midi } from "../live/midi";
import { savedSignals, toldOf } from "../live/signals";
import { aboutEntry, everySong } from "../setlist/about";
import { HYMN } from "../song/demo";
import { AS_RECORDED, type Manner } from "../song/manner";
import type { Recording } from "../song/recording";
import { type Entry, planned } from "../song/setlist";
import { tracksOf } from "../song/tracks";
import { workshop } from "../song/workshop";
import { isApple } from "../ui/device";
import { useOffline } from "../ui/offline";
import { shell } from "../ui/shell";
import { type Condition, judgeBefore, readSound, type SongState, type Sound } from "./before";
import { freeSpace, isInstalled } from "./environment";
import type { Verdict } from "./verdict";

/** Lo que cambia mientras se mira: enchufan el cargador, suben el volumen. En milisegundos. */
const EVERY = 1000;

interface Battery extends EventTarget {
  level: number;
  charging: boolean;
}

/** `undefined` es que todavía no se sabe, y `null` que el navegador no lo dice. */
function useBattery() {
  const [battery, setBattery] = useState<Condition["battery"] | undefined>();
  useEffect(() => {
    let gone = false;
    let found: Battery | null = null;
    const show = () => {
      if (!gone) setBattery(found && { level: found.level, charging: found.charging });
    };
    const ask = (navigator as { getBattery?: () => Promise<Battery> }).getBattery;
    Promise.resolve(ask?.call(navigator) ?? null)
      .catch(() => null)
      .then((battery) => {
        found = battery;
        show();
        if (gone) return;
        found?.addEventListener("levelchange", show);
        found?.addEventListener("chargingchange", show);
      });
    return () => {
      gone = true;
      found?.removeEventListener("levelchange", show);
      found?.removeEventListener("chargingchange", show);
    };
  }, []);
  return battery;
}

const askSound = () => shell?.sound() ?? "";

function useSound(): Sound | null {
  const [text, setText] = useState(askSound);
  useEffect(() => {
    if (!shell) return;
    const timer = setInterval(() => setText(askSound()), EVERY);
    return () => clearInterval(timer);
  }, []);
  return useMemo(() => readSound(text), [text]);
}

/** A quién se le avisa mientras se toca. Si falta alguno, es ese. `undefined` mientras se busca si está. */
function useTold(): Condition["told"] | undefined {
  const [every] = useState(() => toldOf(savedSignals()));
  useSyncExternalStore(midi.watch, () => midi.version);
  useEffect(() => {
    if (every.length > 0) midi.connect();
  }, [every]);
  const [first] = every;
  if (first === undefined) return null;
  if (midi.state === "ask" || midi.state === "asking") return undefined;
  const lost = every.find((name) => !midi.outputs.includes(name));
  return { to: lost ?? first, there: lost === undefined };
}

/** Lo que lleva un instante averiguar. */
interface Seen extends Pick<Condition, "free" | "spread"> {
  lost: number[];
}

/** Una canción, y cómo la van a tocar. */
interface Wanted {
  id: string;
  manner: Manner;
  state: SongState;
}

/** Las que se van a tocar, cada una una sola vez por cada manera. */
export function wanted(entries: readonly Entry[] | null, songs: readonly Recording[]): Wanted[] {
  const every = everySong(songs);
  const list = entries ?? songs.map(({ id, title }) => planned(id, title));
  const found = new Map<string, Wanted>();
  for (const entry of list) {
    if (!("song" in entry)) continue;
    const about = aboutEntry(entry, every);
    const manner = about?.manner ?? AS_RECORDED;
    const state = about
      ? { title: about.title, unready: about.unready }
      : { title: entry.title, absent: true };
    found.set(`${entry.song} ${manner.shift} ${manner.speed}`, { id: entry.song, manner, state });
  }
  return [...found.values()];
}

/** Cuántas pistas no están enteras. Las del himno, si faltan, la app las hace de nuevo. */
async function countLost(id: string, songs: readonly Recording[]) {
  const recording = id === HYMN ? undefined : songs.find((song) => song.id === id);
  if (!recording) return 0;
  const whole = await Promise.all(tracksOf(recording).stems.map(({ file }) => isComplete(file)));
  return whole.filter((one) => !one).length;
}

/**
 * Revisa lo que hace falta para tocar eso. Sin `entries`, todas las canciones del equipo. `null` mientras
 * mira: es un instante.
 */
export function useBefore(
  entries: readonly Entry[] | null,
  songs: readonly Recording[],
): Verdict | null {
  const list = useMemo(() => wanted(entries, songs), [entries, songs]);
  const [seen, setSeen] = useState<Seen | null>(null);
  const offline = useOffline();
  const battery = useBattery();
  const sound = useSound();
  const told = useTold();
  const making = useSyncExternalStore(workshop.subscribe, () =>
    JSON.stringify(list.map(({ id, manner }) => workshop.making(id, manner)?.step ?? null)),
  );

  useEffect(() => {
    let gone = false;
    const look = async () => {
      const [free, ...lost] = await Promise.all([
        freeSpace(),
        ...list.map(({ id }) => countLost(id, songs)),
      ]);
      if (!gone) setSeen({ free, lost, spread: isSpread() ? outputs() : null });
    };
    void look();
    // Puede haber salido a hacer lugar, o el equipo haber borrado algo.
    const back = () => document.visibilityState === "visible" && void look();
    document.addEventListener("visibilitychange", back);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", back);
    };
  }, [list, songs]);

  if (!seen || battery === undefined) return null;
  const steps: (string | null)[] = JSON.parse(making);
  const states = list.map(({ id, manner, state }, index): SongState => {
    const now = workshop.making(id, manner);
    return {
      ...state,
      lost: seen.lost[index] ?? 0,
      making: steps[index] === "waiting" || steps[index] === "making",
      ...(now?.step === "failed" && { failed: now.problem }),
    };
  });
  const { userAgent, maxTouchPoints } = navigator;
  return judgeBefore(states, {
    ...{ offline, battery, sound, free: seen.free, spread: seen.spread },
    // Si el navegador está preguntando si puede, lo demás ya se muestra.
    told: told ?? null,
    loose: isApple(userAgent, maxTouchPoints) && !isInstalled(),
    handheld: matchMedia("(pointer: coarse)").matches,
  });
}
