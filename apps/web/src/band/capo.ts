import type { Song } from "../song/demo";
import { written } from "../song/manner";
import { recall, remember } from "../ui/memory";

/** Hasta qué traste se puede elegir. Más arriba casi no queda guitarra. */
export const FRETS = 7;

const memory = (song: Song) => `cejilla ${song.id}`;

/** En qué traste la usa quien mira, en esta canción. */
export function capoFor(song: Song): number {
  const saved = Number(recall(memory(song)));
  return Number.isInteger(saved) && saved > 0 && saved <= FRETS ? saved : 0;
}
export const keepCapo = (song: Song, fret: number) => remember(memory(song), fret || null);

/** Los acordes que hay que hacer con la mano. Suena en el tono de siempre, y ese es el que se dice. */
export const fingered = (song: Song, fret: number): Song =>
  fret === 0 ? song : { ...written(song, -fret), key: song.key };

/** Si no hay ningún acorde escrito, no hay nada que cambiar. */
export const hasChords = ({ sections }: Song) =>
  sections.some(
    ({ chords, lines }) =>
      chords.some((bar) => /[A-G]/.test(bar)) || lines.some(({ text }) => /\[[A-G]/.test(text)),
  );
