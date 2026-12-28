/** Un repertorio: qué canciones van en una fecha, en qué orden y cómo se pasa de una a otra. */
import type { Endless } from "./endless";
import type { Manner } from "./manner";

/** Cómo se pasa a la que sigue. */
export type Pass = "wait" | "go" | "join" | "blend";

export const PASSES: readonly { value: Pass; name: string; detail: string }[] = [
  { value: "wait", name: "Espera", detail: "La que sigue queda lista, y empieza cuando la tocan." },
  { value: "go", name: "Sigue sola", detail: "Al terminar cuenta, y arranca la que sigue." },
  { value: "join", name: "Pegada", detail: "La que sigue entra justo en el compás, sin cuenta." },
  {
    value: "blend",
    name: "Fundido",
    detail: "El final se va apagando mientras cuenta la que sigue.",
  },
];

interface Common {
  /** Único en la lista: la misma canción puede ir dos veces. */
  id: string;
  /** Cómo se llama. El de una canción queda por si después la borran: mientras esté, vale el de ella. */
  title: string;
  /** Algo para acordarse. Se lee justo antes de empezar. */
  note: string;
  /** Un momento sin canción no termina solo: sigue cuando lo tocan, y no se elige nada. */
  pass: Pass;
}

/** Una canción de la lista. */
export interface Planned extends Common {
  song: string;
  /** En qué tono y a qué tempo va esta vez. Sin esto, como siempre. */
  manner?: Manner | undefined;
  /** El nombre interno del orden en que va. Sin esto, o si lo borraron, como siempre. */
  order?: string | undefined;
}

/** Un momento sin canción: el pad mientras alguien ora, o el click para una que se toca sin pistas. */
export interface Between extends Common {
  moment: Moment;
}

export interface Moment {
  what: Endless;
  key: string;
  /** Como lo marcaría alguien con el pie. */
  tempo: number;
  beatsPerBar: number;
  beatUnit: number;
}

export type Entry = Planned | Between;

export interface Setlist {
  id: string;
  /** Cuándo se lo empezó, en milisegundos. */
  added: number;
  name: string;
  /** El día, como `2026-12-27`. Vacío si no es para ninguno en especial. */
  date: string;
  entries: readonly Entry[];
}

/** Más largo que esto no es para una reunión: es la lista de todas las canciones. */
export const MOST = 60;

export const newId = () => crypto.randomUUID().slice(0, 8);

const two = (value: number) => String(value).padStart(2, "0");

/** Un día sin la hora, para que dé lo mismo en qué huso horario esté el equipo. */
export const dayOf = (date: Date) =>
  `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

const dateOf = (day: string) => {
  const [year = 1970, month = 1, date = 1] = day.split("-").map(Number);
  return new Date(year, month - 1, date);
};

const later = (date: Date, days: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

/** El domingo que viene, o ese mismo día si ya es domingo. */
const sunday = (from: Date) => dayOf(later(from, (7 - from.getDay()) % 7));

/** Casi siempre se lo arma para el domingo. */
export const newSetlist = (now: Date): Setlist => ({
  id: newId(),
  added: now.getTime(),
  name: "",
  date: sunday(now),
  entries: [],
});

/** El mismo, para volver a usarlo: el domingo que sigue al de ese, o el próximo si ya pasó. */
export function copied(setlist: Setlist, now: Date): Setlist {
  const from = setlist.date >= dayOf(now) ? later(dateOf(setlist.date), 1) : now;
  return {
    ...setlist,
    id: newId(),
    added: now.getTime(),
    date: setlist.date && sunday(from),
    entries: setlist.entries.map((entry) => ({ ...entry, id: newId() })),
  };
}

const WEEKDAY = new Intl.DateTimeFormat("es", { weekday: "long" });
const DAY = new Intl.DateTimeFormat("es", { day: "numeric", month: "long" });
const WITH_YEAR = new Intl.DateTimeFormat("es", { day: "numeric", month: "long", year: "numeric" });
const MONTH = new Intl.DateTimeFormat("es", { month: "long" });
const MONTH_AND_YEAR = new Intl.DateTimeFormat("es", { month: "long", year: "numeric" });
/** Más lejos que esto, en días, sin el año no se sabe cuál es. */
const FAR = 180;

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const isFar = (date: Date, now: Date) =>
  Math.abs(date.getTime() - now.getTime()) > FAR * 86_400_000;

function longDay(day: string, now: Date) {
  const date = dateOf(day);
  return `${WEEKDAY.format(date)} ${(isFar(date, now) ? WITH_YEAR : DAY).format(date)}`;
}

const nearly = (day: string, now: Date) =>
  day === dayOf(now) ? "Hoy" : day === dayOf(later(now, 1)) ? "Mañana" : "";

type Named = Pick<Setlist, "name" | "date">;

/** Cómo se lo muestra: por su día, y con el nombre que le hayan puesto. */
export function headline({ name, date }: Named, now: Date): { title: string; detail: string } {
  if (!date) return { title: name || "Sin fecha", detail: "" };
  const near = nearly(date, now);
  return { title: capital(`${near && `${near}, `}${longDay(date, now)}`), detail: name };
}

/** Lo mismo, para leerlo de lejos: el día bien grande, y arriba cuándo es y cómo se llama. */
export function poster({ name, date }: Named, now: Date): { over: string; title: string } {
  if (!date) return { over: "", title: name || "Sin fecha" };
  const day = dateOf(date);
  const when = nearly(date, now) || (isFar(day, now) ? MONTH_AND_YEAR : MONTH).format(day);
  return {
    over: [capital(when), name].filter(Boolean).join(" · "),
    title: `${capital(WEEKDAY.format(day))} ${day.getDate()}`,
  };
}

/** Un nombre que vale cualquier día: el año y el «Hoy» sobran para reconocerlo entre los de una canción. */
export function lastingName({ name, date }: Named): string {
  if (!date) return name || "Un repertorio";
  const day = dateOf(date);
  return capital(`${WEEKDAY.format(day)} ${DAY.format(day)}`);
}

export const isPast = ({ date }: Pick<Setlist, "date">, now: Date) =>
  date !== "" && date < dayOf(now);

/** El día en que fue cada canción por última vez, según los repertorios que ya pasaron o son de hoy. */
export function lastTimes(setlists: readonly Setlist[], now: Date): ReadonlyMap<string, string> {
  const last = new Map<string, string>();
  for (const { date, entries } of setlists) {
    if (!date || date > dayOf(now)) continue;
    for (const entry of entries) {
      if ("song" in entry && date > (last.get(entry.song) ?? "")) last.set(entry.song, date);
    }
  }
  return last;
}

const NEAR = new Intl.RelativeTimeFormat("es", { numeric: "auto" });
const LONG_AGO = new Intl.RelativeTimeFormat("es");

/** Hace cuánto fue ese día, como se lo diría: «ayer», «hace 3 semanas». */
export function ago(day: string, now: Date): string {
  const days = Math.round((dateOf(dayOf(now)).getTime() - dateOf(day).getTime()) / 86_400_000);
  if (days < 14) return NEAR.format(-days, "day");
  if (days < 60) return LONG_AGO.format(-Math.round(days / 7), "week");
  if (days < 350) return LONG_AGO.format(-Math.round(days / 30.4), "month");
  return LONG_AGO.format(-Math.round(days / 365), "year");
}

/** Primero el que viene, después los que no tienen día y al final los que ya pasaron. */
export function inOrder(setlists: readonly Setlist[], now: Date): Setlist[] {
  const place = (one: Setlist) => (isPast(one, now) ? 2 : one.date ? 0 : 1);
  return [...setlists].sort((one, other) => {
    const between = place(one) - place(other);
    if (between !== 0) return between;
    if (one.date === other.date) return other.added - one.added;
    // De los que vienen interesa el más cercano, y de los que pasaron también.
    return one.date < other.date === (place(one) === 0) ? -1 : 1;
  });
}

/** Una canción nueva en la lista. */
export const planned = (song: string, title: string): Planned => ({
  id: newId(),
  song,
  title,
  note: "",
  pass: "wait",
});

export const between = (title: string, moment: Moment): Between => ({
  id: newId(),
  title,
  note: "",
  pass: "go",
  moment,
});

/** Lo de `from` pasa a estar en `to`, y lo demás se corre. */
export function moved<T>(list: readonly T[], from: number, to: number): readonly T[] {
  if (from === to || !(from in list) || !(to in list)) return list;
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** Los órdenes que se usan en otro lado: en los demás repertorios, y en los demás renglones de este. */
export const usedElsewhere = (
  setlists: readonly Setlist[],
  setlist: string,
  entry: string,
): ReadonlySet<string> =>
  new Set(
    setlists.flatMap(({ id, entries }) =>
      entries
        .filter((one) => id !== setlist || one.id !== entry)
        .flatMap((one) => ("song" in one && one.order) || []),
    ),
  );

/** Las listas donde está una canción. */
export const using = (setlists: readonly Setlist[], song: string) =>
  setlists.filter(({ entries }) => entries.some((entry) => "song" in entry && entry.song === song));

/** La lista escrita, para mandársela a la banda. `about` es lo que va al lado de cada nombre. */
export function asText(
  setlist: Setlist,
  now: Date,
  about: (entry: Entry) => { title: string; detail: string },
): string {
  const { name, date, entries } = setlist;
  const head = [date && capital(longDay(date, now)), name].filter(Boolean);
  const lines = entries.map((entry, index) => {
    const { title, detail } = about(entry);
    const line = `${index + 1}. ${title}${detail && ` (${detail})`}`;
    return entry.note ? `${line}\n   ${entry.note}` : line;
  });
  return [...head, ...(head.length > 0 ? [""] : []), ...lines].join("\n");
}
