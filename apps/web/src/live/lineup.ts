/** Un repertorio, visto desde la canción que está en escena. */
import { type Notation, spell } from "../song/chords";
import { lasting, type Song } from "../song/demo";
import { momentText } from "../song/moment";
import type { Moment, Pass } from "../song/setlist";
import { minutes } from "../ui/time";
import type { ListHands } from "./hands";
import type { Program } from "./program";

export interface Row {
  id: string;
  title: string;
  note: string;
  /** Cómo se pasa a la que viene después. */
  pass: Pass;
  /** Como va a sonar. `null` si no está en este equipo. */
  song: Song | null;
  /** Qué suena, si es un momento sin canción. */
  moment?: Moment;
  /** En qué orden va, si no es el de siempre. */
  order?: string | undefined;
}

export interface Lineup {
  id: string;
  /** Cómo se llama el repertorio. */
  title: string;
  detail: string;
  rows: readonly Row[];
}

/** Lo que una canción necesita saber del repertorio del que es parte. */
export interface Around {
  lineup: Lineup;
  program: ListHands;
  coming: Coming | null;
  /** Abre la lista. */
  onList: () => void;
}

/** Lo que viene después de la que está en escena, y cómo se llega. */
export interface Coming extends Row {
  song: Song;
  /** Pidieron pasar ya. */
  hurrying: boolean;
  /** No se pudo dejar lista. Se prueba otra vez cuando le toque. */
  failed: boolean;
}

type Ahead = Pick<Program, "next" | "pass" | "hurrying" | "trouble">;

export function comingIn({ rows }: Lineup, program: Ahead): Coming | null {
  const { next, pass, hurrying, trouble } = program;
  const row = next === null ? undefined : rows[next];
  if (!row?.song) return null;
  return { ...row, song: row.song, pass, hurrying, failed: trouble !== null };
}

/** Cómo se lo dice cuando no hay que tocar nada para que empiece. */
export const HOOKED: Record<Pass, string> = {
  wait: "Que siga sola",
  go: "Sigue sola",
  join: "Sigue pegada",
  blend: "Fundido",
};

export function arrival({ pass, hurrying, failed }: Pick<Coming, "pass" | "hurrying" | "failed">) {
  if (hurrying) return "Ya viene";
  if (failed) return "No se pudo preparar";
  return pass === "wait" ? "Después" : HOOKED[pass];
}

type Told = Pick<Row, "song" | "moment" | "order">;

/** El tono, el tempo, lo que dura y en qué orden va; o qué suena, si es un momento. */
export function facts({ song, moment, order }: Told, notation: Notation): string {
  if (moment) return momentText(moment, notation);
  if (!song) return "No está en este equipo";
  const tempo = Math.round(song.tempo).toLocaleString("es");
  const lasts = minutes(lasting(song));
  return [spell(song.key, notation), tempo, lasts, order].filter(Boolean).join(" · ");
}
