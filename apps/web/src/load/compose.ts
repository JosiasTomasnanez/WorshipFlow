import { LONGEST } from "../song/arrangement";
import { mainTempo, pulse, scaled, type Tempo, trim } from "../song/grid";
import type { ClickAnalysis, Heard } from "../song/heard";
import { usualName } from "../song/key";
import {
  drawing,
  type LeftOut,
  NO_TEMPO,
  type Outlines,
  type Recording,
  soundOf,
  suggested,
  type TempoSource,
  type Track,
  UNTITLED,
} from "../song/recording";
import { announcements } from "../song/suggest";
import { asNamed, type Label, label, sharedTitle } from "./names";

/** Lo que dicen los nombres, empezando por el que más vale: el ZIP, las carpetas y las pistas. */
export function told(name: string, paths: readonly string[]): Label {
  const [first = ""] = paths;
  const folders = first
    .split("/")
    .map((_, depth, all) => all.slice(0, depth).join("/"))
    .filter((folder) => folder && paths.every((path) => path.startsWith(`${folder}/`)));
  // «Digno/Stems»: si la de adentro no dice nada, puede decirlo la de afuera.
  const all = [name, ...folders.reverse(), sharedTitle(paths)].filter(Boolean).map(label);
  const best = all.find(({ title }) => title);
  return {
    title: best?.title ?? (asNamed(name) || UNTITLED),
    credits: best?.credits ?? "",
    key: all.find(({ key }) => key)?.key ?? null,
    bpm: [...all, ...paths.map(label)].find(({ bpm }) => bpm)?.bpm ?? null,
  };
}

/** Menos golpes que estos pueden ser cualquier cosa. */
const FEWEST_BEATS = 8;
/** Lo que puede errar el nombre de un archivo, que suele redondear. */
const CLOSE = 0.03;

const usable = (analysis: ClickAnalysis | null): readonly Tempo[] | null =>
  analysis && analysis.beatCount >= FEWEST_BEATS && analysis.segments.length > 0
    ? analysis.segments.map(
        ({ startSeconds: start, bpm, beatsPerBar, beatUnit, bars, endBpm }): Tempo => ({
          start,
          bpm,
          beatsPerBar,
          beatUnit,
          bars,
          ...(endBpm !== undefined && { endBpm }),
        }),
      )
    : null;

/** Un click en corcheas suena al doble de lo que se cuenta. Si el nombre dice el tempo, eso vale. */
function agreeing(tempo: readonly Tempo[], bpm: number | null): readonly Tempo[] {
  const main = mainTempo(tempo);
  if (!main || !bpm) return tempo;
  const near = (one: number) => Math.abs(one - bpm) / bpm < CLOSE;
  if (near(pulse(main) * 2)) return scaled(tempo, 2);
  return near(pulse(main) / 2) ? scaled(tempo, 0.5) : tempo;
}

/** Si hace falta escuchar a la banda para saber el tempo: no hay un click que lo diga. */
export const needsBand = ({ click }: Pick<Heard, "click">) => usable(click) === null;

export interface Ingredients {
  id: string;
  added: number;
  label: Label;
  sampleRate: number;
  tracks: readonly Track[];
  left: readonly LeftOut[];
  outlines: Outlines;
  heard: Heard;
}

/** Arma la canción con lo que se leyó en los nombres y lo que se escuchó en las pistas. */
export function compose(ingredients: Ingredients): Recording {
  const { id, added, label, sampleRate, tracks, left, outlines, heard } = ingredients;
  const sound = soundOf(tracks, outlines);
  const clicked = usable(heard.click);
  const played = clicked ?? usable(heard.tempo);
  const tempo = played
    ? agreeing(played, label.bpm)
    : [{ ...NO_TEMPO, bpm: label.bpm ?? NO_TEMPO.bpm, start: sound.start }];
  const tempoSource: TempoSource = clicked ? "click" : played ? "music" : "guess";
  const span = trim(tempo, sound.start, sound.end);
  const spoken = heard.guide ? announcements(heard.guide, tempo).slice(0, LONGEST) : [];
  const { key } = heard;
  return {
    id,
    added,
    title: label.title,
    credits: label.credits,
    key: usualName(label.key ?? key?.key ?? ""),
    otherKey:
      label.key || !key?.relativeDoubt || !key.alternative ? null : usualName(key.alternative),
    sampleRate,
    sound,
    tracks,
    left,
    tempo,
    tempoSource,
    ...span,
    ...suggested({ spoken, tracks }, outlines, tempo, span),
    order: null,
    lines: [],
    chords: [],
    wave: drawing(tracks, outlines, tempo, span),
    spoken,
  };
}

/** Las que se abren para tocar. El click no: ya lo hace la app. */
export const switchedOn = (tracks: readonly Omit<Track, "on">[]): Track[] =>
  tracks.map((track) => ({ ...track, on: track.kind !== "click" }));
