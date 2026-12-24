/** Un momento sin canción, armado como una de una sola parte: para todo lo demás es una canción más. */
import { arrange, recorded } from "./arrangement";
import { type Notation, spell } from "./chords";
import type { Song } from "./demo";
import { ENDLESS, padded } from "./endless";
import { inThrees } from "./grid";
import type { Between, Moment } from "./setlist";

/** Lo que se elija en uno, como el click, vale para todos: son de quien toca, y no de una canción. */
const MOMENT = "momento";

/** Con la frecuencia de las canciones de al lado, para que salga por el mismo lugar que ellas. */
export function momentSong(
  { title, moment }: Pick<Between, "title" | "moment">,
  sampleRate: number,
): Song {
  const { what, key, tempo, beatsPerBar, beatUnit } = moment;
  const quarters = inThrees(moment) ? tempo * 1.5 : tempo;
  const beat = (sampleRate * 240) / (quarters * beatUnit);
  const bar = Math.round(beat * beatsPerBar);
  const base: Song = {
    ...{ id: MOMENT, title, credits: "", key, tempo, beatsPerBar, beatUnit, stems: [] },
    sections: [
      {
        ...{ name: title, kind: "interlude", start: 0, end: bar, bars: 1, early: 0 },
        ...{ lines: [], chords: [""], wave: [] },
      },
    ],
    timeline: {
      sampleRate,
      length: bar,
      beats: Array.from({ length: beatsPerBar }, (_, n) => ({
        frame: Math.round(n * beat),
        downbeat: n === 0,
      })),
      sections: [
        { start: 0, early: 0 },
        { start: bar, early: 0 },
      ],
      cuts: [{ at: 0, from: 0 }],
      fadeFrom: bar,
    },
  };
  return arrange(base, { ...recorded(base), order: [what] });
}

export const isMoment = ({ id }: Pick<Song, "id">) => id === MOMENT;

/** Qué suena en él: «Click y pad en G, 72». */
export function momentText({ what, key, tempo }: Moment, notation: Notation): string {
  const name = ENDLESS.find((one) => one.what === what)?.name ?? "";
  const where = padded({ endless: what }) ? ` en ${spell(key, notation)}` : "";
  return `${name}${where}${what === "pad" ? "" : `, ${tempo}`}`;
}
