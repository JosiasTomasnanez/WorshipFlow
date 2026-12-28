/**
 * Las pistas de una canción en otro tono o a otro tempo.
 *
 * Son archivos aparte, que se hacen una vez y quedan en el equipo: rehacer una pista lleva unos segundos, y
 * tocando no hay tiempo. La grabación queda como estaba.
 */
import { type Media, MediaError } from "../audio/media";
import type { Problem } from "../audio/media.worker";
import type { Recorded, StretchCut } from "../audio/media-host";
import { checkRoom } from "../audio/room";
import { isComplete, removeFile, sizeOf } from "../audio/storage";
import { Team } from "../audio/team";
import type { Manner } from "./manner";
import { preparing } from "./prepare-demo";

/** Van con esto adelante: así se sabe cuáles sobran sin tocar lo que cargó la persona. */
export const VERSIONS = "version-";
/** Se sube cuando cambia la forma de hacerlas, para que no quede ninguna de las de antes. */
const METHOD = 1;

/** Una pista de la grabación. */
export interface Stem {
  file: string;
  kind: string;
}

/** Un archivo que hay que hacer, y con qué. */
interface Version {
  file: string;
  from: string;
  /** El ritmo se corta entre golpe y golpe, mirando todas estas a la vez. */
  has: Exclude<Recorded, object> | { beside: readonly string[] };
}

/** Marcan el tiempo: se corren sus golpes sin tocarles el sonido, y no cambian de tono. */
const RHYTHM = new Set(["drums", "click", "guide"]);

/** Alcanza para saber si es el mismo grupo de pistas o cambió alguna. */
function digest(names: readonly string[]): string {
  let hash = 0x811c9dc5;
  for (const char of names.join()) {
    hash = Math.imul(hash ^ (char.codePointAt(0) as number), 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

function versionOf(
  { file, kind }: Stem,
  stems: readonly Stem[],
  { shift, speed }: Manner,
): Version | null {
  const name = (how: string) =>
    `${VERSIONS}${file.replace(/\.flac$/, "")}_${how}_${Math.round(speed * 1e6)}_${METHOD}.flac`;
  if (RHYTHM.has(kind)) {
    // Solo cambia el tono: la batería es la misma.
    if (speed === 1) return null;
    // Los platillos de una pista suenan con el bombo de otra: si cada una se cortara por su lado, se oiría.
    const beside = kind === "drums" ? stems.filter((one) => one.kind === kind) : [{ file }];
    const files = beside.map((one) => one.file);
    return { file: name(`r${digest(files)}`), from: file, has: { beside: files } };
  }
  if (shift === 0 && speed === 1) return null;
  const has = kind === "voices" ? "voices" : "notes";
  return { file: name(`${has[0]}${shift}`), from: file, has };
}

const versionsOf = (stems: readonly Stem[], manner: Manner) =>
  stems.map((stem) => versionOf(stem, stems, manner));

/** Los archivos que se tocan, en el mismo orden que las pistas. Los que no cambian son los de la grabación. */
export const filesIn = (stems: readonly Stem[], manner: Manner): string[] =>
  versionsOf(stems, manner).map((version, index) => version?.file ?? (stems[index] as Stem).file);

async function missingOf(stems: readonly Stem[], manner: Manner): Promise<Version[]> {
  const missing: Version[] = [];
  for (const version of versionsOf(stems, manner)) {
    if (version && !(await isComplete(version.file))) missing.push(version);
  }
  return missing;
}

/** Si ya se puede tocar así, sin esperar nada. */
export const areReady = async (stems: readonly Stem[], manner: Manner) =>
  (await missingOf(stems, manner)).length === 0;

export interface VersionOptions {
  /** Cuánto va, de 0 a 1. Si no faltaba nada, no avisa. */
  onProgress?(part: number): void;
  signal?: AbortSignal | undefined;
  /** De a una, sin apuro: hay otra canción sonando. */
  aside?: boolean | undefined;
}

/** Con esto, la que no sirve es la pista de la grabación: las demás se pueden hacer igual. */
const SPOILED = new Set<Problem>(["damaged", "unreadable", "unsupported", "missing"]);

/** Cuánto cuesta cada una, comparada con las demás. Las notas son lo que más cuentas lleva. */
const COST = { notes: 1, voices: 0.6, rhythm: 0.2 };
const costOf = ({ has }: Version) => COST[typeof has === "string" ? has : "rhythm"];

/**
 * Hace las que falten. Devuelve los archivos que se tocan, y de cuáles de la grabación no se pudo leer nada:
 * en esas no queda archivo, y al tocar van en silencio.
 */
export async function makeVersions(
  stems: readonly Stem[],
  manner: Manner,
  options: VersionOptions = {},
): Promise<{ files: string[]; spoiled: string[] }> {
  const files = filesIn(stems, manner);
  if (await areReady(stems, manner)) return { files, spoiled: [] };
  const spoiled = await preparing(options.signal, async () =>
    // Mientras se esperaba el turno las pudo haber hecho otro.
    make(await missingOf(stems, manner), manner, options),
  );
  return { files, spoiled };
}

async function make(
  missing: readonly Version[],
  { shift: semitones, speed }: Manner,
  { onProgress, signal, aside }: VersionOptions,
): Promise<string[]> {
  if (missing.length === 0) return [];
  const sizes = await Promise.all(missing.map(({ from }) => sizeOf(from)));
  const bytes = sizes.reduce((sum, size) => sum + size, 0) / speed;
  await checkRoom(bytes * 0.7, bytes * 1.2);

  const spoiled: string[] = [];
  const parts = missing.map(() => 0);
  const whole = missing.reduce((sum, version) => sum + costOf(version), 0);
  const report = (index: number, part: number) => {
    parts[index] = part;
    const done = missing.reduce((sum, one, n) => sum + costOf(one) * (parts[n] as number), 0);
    onProgress?.(Math.min(1, done / whole));
  };

  const cuts = new Map<string, Promise<readonly StretchCut[]>>();
  /** Se buscan una sola vez para todo el grupo. Las demás esperan. */
  const cutsFor = (media: Media, beside: readonly string[], onPart: (part: number) => void) => {
    const key = beside.join();
    const found =
      cuts.get(key) ??
      media.ask<readonly StretchCut[]>({ type: "cuts", files: beside, speed }, [], onPart);
    cuts.set(key, found);
    return found;
  };

  onProgress?.(0);
  // Lo que más tarda primero: así ningún hilo se queda solo al final con lo más largo.
  const order = missing
    .map((_, index) => index)
    .sort((a, b) => costOf(missing[b] as Version) - costOf(missing[a] as Version));
  const team = new Team(signal, aside ? 1 : undefined);
  try {
    await team.each(order, async (media, index) => {
      const { file, from, has } = missing[index] as Version;
      try {
        const recorded: Recorded =
          typeof has === "string"
            ? has
            : { rhythm: await cutsFor(media, has.beside, (part) => report(index, part / 2)) };
        const begun = parts[index] as number;
        await media.ask(
          { type: "change", file: from, to: file, semitones, speed, has: recorded },
          [],
          (part) => report(index, begun + (1 - begun) * part),
        );
      } catch (error) {
        if (!(error instanceof MediaError) || !SPOILED.has(error.problem)) throw error;
        await removeFile(file);
        spoiled.push(from);
      }
      report(index, 1);
    });
  } catch (error) {
    for (const { file } of missing) if (!(await isComplete(file))) await removeFile(file);
    throw error;
  } finally {
    team.stop();
  }
  return spoiled;
}
