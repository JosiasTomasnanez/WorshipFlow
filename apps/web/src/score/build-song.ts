import type { BandTrack } from "../audio/media-host";
import { checkRoom } from "../audio/room";
import { keepFiles } from "../audio/storage";
import { Team } from "../audio/team";
import type { TrackProgress } from "../load/load-song";
import { addSong, LOADING, outlinesOf, sweep, trackFile } from "../song/library";
import { pack, type Recording } from "../song/recording";
import { type Score, toBand } from "../song/score";
import { bytesOf, compose, EVERYONE, PLAYERS, type Played, RATE } from "./compose";

/** Entre lo que ocupa sin comprimir y lo que ocupa guardada: por lo bajo, y casi siempre. */
const SMALLEST = 0.2;
const USUAL = 0.45;

/** Las que más tardan primero: así ningún hilo se queda solo al final con la más larga. */
const SLOWEST: readonly BandTrack[] = [
  ...(["acoustic", "organ", "strings", "piano", "electric"] as const),
  ...(["drums", "percussion", "bass"] as const),
];

/** Lo que escribieron. */
export interface Written {
  title: string;
  credits: string;
  score: Score;
}

interface BuildOptions {
  onProgress?(tracks: readonly TrackProgress[]): void;
  signal?: AbortSignal;
  /** Cómo estaba, si ya la habían armado. */
  before?: Recording | undefined;
}

/**
 * La banda toca la canción y queda guardada, como si se hubieran cargado sus pistas. Si algo sale mal, la de
 * antes sigue como estaba.
 */
export const buildSong = (written: Written, options: BuildOptions = {}): Promise<Recording> =>
  navigator.locks.request(LOADING, options.signal ? { signal: options.signal } : {}, () =>
    build(written, options),
  );

const numberOf = (file: string) => Number(/-(\d+)\.flac$/.exec(file)?.[1] ?? -1);
const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

async function build(written: Written, options: BuildOptions): Promise<Recording> {
  const { title, credits, score } = written;
  const { onProgress, signal, before } = options;
  await sweep();
  void keepFiles();

  const id = before?.id ?? crypto.randomUUID().slice(0, 8);
  const sheet = toBand(score);
  const known = await reusable(written, before);
  const band = EVERYONE.filter((who) => score.band.includes(who));
  // Los archivos de antes no se pisan: hasta que estén todos los nuevos, la canción es la que era.
  const next = 1 + Math.max(-1, ...(before?.tracks ?? []).map(({ file }) => numberOf(file)));
  const played = band.map(
    (who, index): Played =>
      known.get(who) ?? { who, file: trackFile(id, next + index), outline: new Uint8Array() },
  );
  const progress = played.map(
    ({ who, outline }): TrackProgress => ({
      name: PLAYERS[who].name,
      ...(known.has(who) ? { part: 1, outline } : { part: 0 }),
    }),
  );
  const change = (index: number, news: Partial<TrackProgress>) => {
    progress[index] = { ...(progress[index] as TrackProgress), ...news };
    onProgress?.([...progress]);
  };
  const left = SLOWEST.filter((who) => band.includes(who) && !known.has(who));
  let fades = left.length < band.length ? (before?.sound.fades ?? 0) : 0;
  onProgress?.([...progress]);

  if (left.length === 0) return save();
  const bytes = bytesOf({ ...score, band: left });
  await checkRoom(bytes * SMALLEST, bytes * USUAL);
  const team = new Team(signal);
  try {
    await team.each(left, async (media, track) => {
      const index = band.indexOf(track);
      const own = played[index] as Played;
      const { frames, outline } = await media.ask<{ frames: number; outline: Float32Array }>(
        { type: "band", score: sheet, track, file: own.file },
        [],
        (part) => change(index, { part }),
      );
      fades = Math.max(fades, frames / RATE);
      played[index] = { ...own, outline: pack(outline) };
      change(index, { part: 1, outline: played[index].outline });
    });
    signal?.throwIfAborted();
    return await save();
  } finally {
    team.stop();
    // Las que ya no se usan, o las que quedaron por la mitad.
    await sweep();
  }

  async function save() {
    const { recording, outlines } = compose({ id, title, credits, score, played, fades, before });
    await addSong(recording, outlines);
    return recording;
  }
}

/**
 * Las pistas que van a sonar igual que antes: si se corrigió la letra o se sumó un músico, no hay que volver a
 * tocar todo. Si no se cambió nada se toca de nuevo: puede que alguna se haya dañado.
 */
async function reusable({ title, credits, score }: Written, before: Recording | undefined) {
  const known = new Map<BandTrack, Played>();
  if (!before?.score || !same(toBand(before.score), toBand(score))) return known;
  const untouched =
    same(before.score, score) && before.title === title && before.credits === credits;
  if (untouched) return known;
  const outlines = await outlinesOf(before.id);
  for (const [index, { id, file, damaged }] of before.tracks.entries()) {
    const outline = outlines[index];
    if (outline && !damaged) known.set(id as BandTrack, { who: id as BandTrack, file, outline });
  }
  return known;
}
