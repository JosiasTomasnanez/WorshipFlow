/** Lo que cada uno se anota en una parte: «arpegio», «entro yo». Es de este equipo, y no lo ve nadie más. */
import { recall, remember } from "../ui/memory";
import type { Song } from "./demo";

/** Por el nombre de la parte: lo que vale para un coro vale para todos los que se llaman así. */
export type Notes = Readonly<Record<string, string>>;

/** Tiene que leerse de un vistazo. */
export const LONGEST_NOTE = 60;

const keyOf = (id: string) => `mis notas ${id}`;

export function savedNotes(id: string): Notes {
  const saved = recall(keyOf(id));
  if (typeof saved !== "object" || saved === null) return {};
  return Object.fromEntries(
    Object.entries(saved).filter(
      ([, note]) => typeof note === "string" && note.length > 0 && note.length <= LONGEST_NOTE,
    ),
  );
}

export const saveNotes = (id: string, notes: Notes) =>
  remember(keyOf(id), Object.keys(notes).length > 0 ? notes : null);
/** Lo que se guardó de una canción que ya no está. */
export const forgetNotes = (id: string) => remember(keyOf(id), null);

export function withNote(notes: Notes, name: string, note: string): Notes {
  const { [name]: _, ...rest } = notes;
  return note ? { ...rest, [name]: note } : rest;
}

/** La canción con lo anotado en cada parte, para mostrarla. */
export function noted(song: Song, notes: Notes): Song {
  if (Object.keys(notes).length === 0) return song;
  const own = (name: string) => (Object.hasOwn(notes, name) ? notes[name] : undefined);
  return {
    ...song,
    sections: song.sections.map((one) => ({ ...one, note: own(one.name) })),
  };
}
