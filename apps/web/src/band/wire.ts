/** Lo que viaja por el wifi entre el equipo que dirige y los demás. */
import type { Lineup } from "../live/lineup";
import type { Source } from "../live/look";
import type { Mix } from "../live/mix";
import type { Program } from "../live/program";
import type { Song } from "../song/demo";
import { readShift, type Shift } from "./shift";
import { type Facts, readTap, type Tap } from "./taps";

/** Por dónde va la canción, y a qué hora. Con eso cada pantalla sigue sola. */
export interface Now extends Omit<Source, "time"> {
  type: "now";
  /** De cuál es: el número con el que se la mandó. */
  song: number;
  /** En milisegundos del reloj compartido. */
  at: number;
}

/** Lo que manda el que dirige. */
export type Down =
  | Now
  /** Una canción, ya con su orden, su tono y su tempo. La que sigue va antes: al pasar ya está. */
  | { type: "song"; number: number; song: Song }
  /** El repertorio del que es parte, si se toca uno. */
  | { type: "list"; lineup: Lineup | null }
  | Turn
  /** Lo que puede hacer ese equipo, y si pidió algo que todavía no le contestaron. */
  | { type: "you"; may: boolean; wishes: boolean }
  /** La mezcla de esa canción, a quien la tiene a la vista. `got` es lo último suyo que ya está ahí. */
  | { type: "mix"; song: number; mix: Mix; got: number }
  /** Cuánto suena cada perilla ahora, para los medidores. */
  | { type: "levels"; levels: number[] };

/** Lo que hace falta saber de la lista mientras se toca. */
export const LISTED = [
  ...(["at", "next", "previous", "pass"] as const),
  ...(["hurrying", "trouble", "running", "sounding"] as const),
];

/** Cuál está en escena, y qué viene después. */
export interface Turn extends Pick<Program, (typeof LISTED)[number]> {
  type: "turn";
  /** El número con el que se la mandó. `null` si no hay ninguna. */
  song: number | null;
  /** En qué orden va, si no es el de siempre. */
  order?: string | undefined;
  /** Está abierta: se puede tocar. */
  ready: boolean;
}

/** Lo que mandan los demás. */
export type Up =
  | { type: "hello"; token: string; name: string; device: string }
  /** Quiere manejar, o ya no. */
  | { type: "wish"; on: boolean }
  /** Cuándo lo tocó, en qué canción, y qué estaba viendo. */
  | { type: "tap"; at: number; song: number; saw: Facts; tap: Tap }
  /** Tiene la mezcla a la vista. Se repite mientras sea así. */
  | { type: "mixing" }
  /** Movió algo de la mezcla de esa canción. */
  | { type: "shift"; at: number; song: number; number: number; shift: Shift };

/** Un nombre más largo que esto no entra en la lista. */
export const LONGEST_NAME = 24;

/** Con este número se despide a quien no puso bien el código. */
export const WRONG_CODE = 4001;
/** Y con este, a una conexión que ya no hace falta: el mismo equipo entró de nuevo. */
export const REPLACED = 4000;

const text = (value: unknown, longest: number) =>
  typeof value === "string" ? value.trim().slice(0, longest) : "";

/** Lo que llega de afuera puede ser cualquier cosa: lo que no se entiende, no se hace. */
export function readUp(message: string): Up | null {
  try {
    const { type, ...rest } = JSON.parse(message) ?? {};
    if (type === "hello") {
      const token = text(rest.token, 64);
      const name = text(rest.name, LONGEST_NAME);
      return token ? { type, token, name, device: text(rest.device, LONGEST_NAME) } : null;
    }
    if (type === "wish") return { type, on: rest.on === true };
    if (type === "mixing") return { type };
    if (type === "shift") {
      const [at, song, number] = [rest.at, rest.song, rest.number].map(Number) as [
        number,
        number,
        number,
      ];
      const shift = readShift(rest.shift);
      return shift && Number.isSafeInteger(number) ? { type, at, song, number, shift } : null;
    }
    const tap = readTap(rest.tap);
    if (type !== "tap" || !tap || !rest.saw) return null;
    return { type, at: Number(rest.at), song: Number(rest.song), saw: rest.saw, tap };
  } catch {
    return null;
  }
}

/** Una canción de la lista, sin lo que solo hace falta para seguirla mientras suena. */
const light = (song: Song): Song => ({
  ...song,
  stems: [],
  sections: song.sections.map((section) => ({ ...section, wave: [] })),
  timeline: { ...song.timeline, beats: [], sections: [], cuts: [], fades: [] },
});

export const lightList = (lineup: Lineup): Lineup => ({
  ...lineup,
  rows: lineup.rows.map((row) => ({ ...row, song: row.song && light(row.song) })),
});
