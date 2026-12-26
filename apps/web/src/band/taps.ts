/** Los toques de quien maneja desde otro equipo: cuáles hay, y cuándo hay que hacerles caso. */
import type { ListHands, SongHands } from "../live/hands";
import type { Row } from "../live/lineup";
import type { View } from "../live/look";
import type { Stage } from "../live/stage";

/** Lo que cambia qué hace un botón. */
export const factsOf = (view: View) => ({
  moving: view.mode === "playing" || view.mode === "countIn",
  ending: view.ending,
  section: view.section,
  repeating: view.repeating,
  lowered: view.lowered,
  free: view.free !== null,
  queued: view.queued?.section ?? null,
});
export type Facts = ReturnType<typeof factsOf>;

/**
 * Los de la canción, y qué tiene que seguir igual para que valgan. El wifi puede demorar un toque, y mientras
 * tanto cambiar la parte, o tocar lo mismo otra persona: si lo que se veía ya no es así, era para otra cosa.
 */
const SONG = {
  start: ["moving"],
  advance: ["moving", "ending", "section", "queued"],
  playPause: ["moving", "ending"],
  pause: ["moving"],
  rewind: ["moving"],
  goTo: ["moving"],
  step: ["moving", "section"],
  again: ["section", "queued"],
  cancelJump: ["queued"],
  toggleRepeat: ["section", "repeating"],
  toggleBand: ["lowered"],
  toggleFree: ["section", "free"],
  padOnly: ["moving", "ending"],
  silencePad: [],
  finish: ["moving", "ending"],
  keepPlaying: ["ending"],
  stopNow: ["ending"],
} as const satisfies Record<Exclude<keyof SongHands, "wake">, readonly (keyof Facts)[]>;

/** Los del repertorio. Las canciones van por su nombre interno: la lista puede haber cambiado. */
const LIST = ["pick", "goTo", "passNow", "cancel", "link"] as const satisfies (keyof ListHands)[];

export type SongTap = keyof typeof SONG;
export type ListTap = (typeof LIST)[number];

/** Con qué va cada uno: una parte, una canción de la lista, o si se quiere o no. */
export type With = number | string | boolean | undefined;

export type Tap = { song: SongTap; with?: With } | { list: ListTap; with?: With };

export const SONG_TAPS = Object.keys(SONG) as SongTap[];

/** Viene de otro equipo: puede ser cualquier cosa. */
export function readTap(value: unknown): Tap | null {
  const { song, list, with: extra } = (value ?? {}) as Record<string, unknown>;
  if (!["number", "string", "boolean", "undefined"].includes(typeof extra)) return null;
  const known = extra as With;
  if (SONG_TAPS.includes(song as SongTap)) return { song: song as SongTap, with: known };
  return LIST.includes(list as ListTap) ? { list: list as ListTap, with: known } : null;
}

/** Lo que vio quien lo tocó sigue igual. */
const stands = (tap: SongTap, saw: Facts, now: Facts) =>
  SONG[tap].every((fact) => saw[fact] === now[fact]);

/** Adónde llega un toque: lo que está en escena en el equipo que dirige. */
export interface Reach {
  stage: Pick<Stage, SongTap | "view" | "song"> | null;
  program: Pick<ListHands, ListTap | "next">;
  rows: readonly Row[];
}

/** Hace lo que pidieron desde otro equipo, si todavía es para lo que está pasando. */
export function obey(tap: Tap, saw: Facts, { stage, program, rows }: Reach) {
  const extra = tap.with;
  if ("list" in tap) {
    const { list } = tap;
    const row = rows.findIndex(({ id }) => id === extra);
    if (list === "cancel") program.cancel();
    else if (list === "link") program.link(extra === true);
    else if (row < 0) return;
    else if (list !== "passNow") program[list](row);
    // Puede que otra persona haya elegido recién cuál es la que sigue.
    else if (row === program.next) program.passNow();
    return;
  }
  if (!stage || !stands(tap.song, saw, factsOf(stage.view()))) return;
  if (tap.song === "goTo") {
    if (typeof extra === "number" && stage.song.sections[extra]) stage.goTo(extra);
  } else if (tap.song === "step") stage.step(extra === -1 ? -1 : 1);
  else stage[tap.song]();
}

/** Los mismos botones que en el equipo que dirige, con un toque que viaja hasta allá. */
export const songHands = (send: (tap: Tap) => void) =>
  Object.fromEntries(
    // El sonido lo tienen que despertar allá, y `wake` no hace nada.
    [...SONG_TAPS, "wake"].map((name) => [
      name,
      (extra?: With) => name !== "wake" && send({ song: name as SongTap, with: extra }),
    ]),
  ) as unknown as SongHands;
