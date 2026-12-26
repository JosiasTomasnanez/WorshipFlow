import type { Incoming } from "../audio/incoming";
import { CopyError, type CopyProblem, INDEX, LONGEST_INDEX, readCopy } from "../copy/format";
import type { Arrived } from "../copy/restore";
import { readTags, type Tags } from "./tags";
import { unzip, ZipError, type ZipProblem } from "./zip";

/** Algo que se eligió o se arrastró. Si vino dentro de una carpeta, `path` la incluye. */
export interface Chosen {
  path: string;
  file: Blob;
}

export interface Loose {
  path: string;
  source: Incoming;
}

/** Las pistas de una canción, antes de leerlas. */
export interface Bundle {
  /** El ZIP o la carpeta de donde salieron. Vacío si se eligieron sueltas. */
  name: string;
  tracks: Loose[];
  /** Si es la canción entera, lo que lleva anotado adentro. */
  tags?: Tags;
}

export interface Refused {
  name: string;
  /**
   * `packed` es un RAR o parecido: hay que abrirlo antes. `other` no es nada que se pueda usar. `away` es
   * que el equipo no lo pudo traer: suele estar en la nube, o lo movieron.
   */
  problem: ZipProblem | CopyProblem | "packed" | "other" | "away";
}

export interface Collected {
  bundles: Bundle[];
  /** Lo que se armó con la app en otro equipo. */
  copies: Arrived[];
  refused: Refused[];
}

const AUDIO = /\.(wav|wave|aiff?|aifc|flac|mp3|m4a|m4b|mp4|aac|alac)$/i;
/** También son audio, pero no se pueden leer: conviene decirlo, y no hacer como que no estaban. */
const OTHER_AUDIO = /\.(ogg|oga|opus|wma|caf|ape|ac3|amr|wv)$/i;
const ZIP = /\.zip$/i;
const PACKED = /\.(rar|7z|tar|t?gz)$/i;
/** Lo que una Mac o Windows agregan por su cuenta. */
const LITTER = /(^|\/)(__MACOSX|\._|\.DS_Store|Thumbs\.db)/i;

const inOrder = new Intl.Collator("es", { numeric: true, sensitivity: "base" });
export const last = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** Google Drive reparte lo que es muy grande en varios ZIP, con la fecha y un número. */
const pieceOf = (name: string) =>
  /^(.*)-\d{8}T\d{6}Z-(?:\d+-)?\d{3}\.zip$/i.exec(name)?.[1] ?? null;

export const isLitter = (path: string) => LITTER.test(path);
/** Un ZIP, y no un pedazo de otro más grande. */
export const isWholeZip = (path: string) => ZIP.test(path) && pieceOf(last(path)) === null;

/** Separa en canciones lo que se eligió: ZIP, carpetas y archivos sueltos. */
export async function collect(chosen: readonly Chosen[]): Promise<Collected> {
  const refused: Refused[] = [];
  const copies: Arrived[] = [];
  const groups = new Map<string, Bundle>();
  const add = (key: string, name: string, tracks: readonly Loose[]) => {
    const group = groups.get(key) ?? { name, tracks: [] };
    group.tracks.push(...tracks);
    groups.set(key, group);
  };

  const open = async (path: string, file: Blob, depth: number) => {
    const name = last(path);
    const tracks: Loose[] = [];
    try {
      const entries = await unzip(file, isWanted);
      const index = entries.find(isIndex);
      if (index) {
        copies.push(await arrived(index, entries));
        return;
      }
      for (const { path: inner, source } of entries) {
        if (ZIP.test(inner)) {
          if (depth > 0) await open(inner, await whole(source), depth - 1);
        } else if (OTHER_AUDIO.test(inner)) {
          refused.push({ name: last(inner), problem: "other" });
        } else if (isEmpty(source)) refused.push({ name: last(inner), problem: "cut" });
        else tracks.push({ path: inner, source });
      }
      const piece = pieceOf(name);
      if (tracks.length > 0) add(piece ?? path, piece ?? name.replace(ZIP, ""), tracks);
    } catch (error) {
      if (!(error instanceof ZipError || error instanceof CopyError)) throw error;
      refused.push({ name, problem: error.problem });
    }
  };

  const sort = async ({ path, file }: Chosen) => {
    const kind = await kindOf(path, file);
    if (kind === "zip") await open(path, file, 1);
    else if (kind === "packed" || kind === "other")
      refused.push({ name: last(path), problem: kind });
    else if (kind === "audio") {
      const source = { blob: file, unpacked: null };
      const [folder = ""] = path.includes("/") ? path.split("/") : [];
      if (isEmpty(source)) refused.push({ name: last(path), problem: "cut" });
      else add(`/${folder}`, folder, [{ path, source }]);
    }
  };
  // Algunas computadoras abren solas lo que se baja: en vez del ZIP queda una carpeta.
  const plain = chosen.map(({ path, file }) => ({ path, source: { blob: file, unpacked: null } }));
  const opened = plain.filter((one) => isIndex(one) && folderOf(one.path) !== "");
  const inCopy = (path: string) =>
    opened.some((index) => path.startsWith(`${folderOf(index.path)}/`));
  for (const index of opened) {
    await arrived(index, plain).then(
      (copy) => copies.push(copy),
      (error) => {
        if (!(error instanceof CopyError)) throw error;
        refused.push({ name: last(folderOf(index.path)), problem: error.problem });
      },
    );
  }
  for (const one of chosen) {
    if (LITTER.test(one.path) || inCopy(one.path)) continue;
    await sort(one).catch((error) => {
      if (!(error instanceof DOMException)) throw error;
      refused.push({ name: last(one.path), problem: "away" });
    });
  }
  const bundles = [...groups.values()].flatMap(songs).map(tidy);
  await Promise.all(bundles.map(sign));
  return { bundles, copies, refused };
}

const isIndex = ({ path }: Loose) => last(path) === INDEX;

/** Una copia hecha con la app. Si la volvieron a comprimir, puede haber quedado adentro de una carpeta. */
async function arrived(index: Loose, all: readonly Loose[]): Promise<Arrived> {
  const home = index.path.slice(0, -INDEX.length);
  const content = await whole(index.source);
  if (content.size > LONGEST_INDEX) throw new CopyError("damaged");
  const copy = readCopy(await content.text());
  const inside = all.filter(({ path }) => path.startsWith(home));
  const sources = new Map(inside.map(({ path, source }) => [path.slice(home.length), source]));
  return { ...copy, sources };
}

const isEmpty = ({ blob, unpacked }: Incoming) => (unpacked ?? blob.size) === 0;

const isWanted = (path: string) =>
  !LITTER.test(path) &&
  (last(path) === INDEX || [AUDIO, OTHER_AUDIO, ZIP].some((kind) => kind.test(path)));

/** Un ZIP adentro de otro. */
async function whole({ blob, unpacked }: Incoming): Promise<Blob> {
  if (unpacked === null) return blob;
  const plain = blob.stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Response(plain).blob().catch(() => {
    throw new ZipError("cut");
  });
}

/** Un celu puede dar el archivo con otro nombre: si no dice qué es, se mira cómo empieza. */
async function kindOf(
  path: string,
  file: Blob,
): Promise<"audio" | "zip" | "packed" | "other" | null> {
  if (AUDIO.test(path)) return "audio";
  const start = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const mark = String.fromCharCode(...start);
  if (mark.startsWith("PK")) return "zip";
  if (mark === "Rar!" || mark.startsWith("7z") || PACKED.test(path)) return "packed";
  if (OTHER_AUDIO.test(path)) return "other";
  if (file.type.startsWith("audio/")) return "audio";
  // Un ZIP que no empieza como tal es otra cosa, o se bajó mal.
  if (ZIP.test(path)) return "zip";
  // Una letra o una tapa al lado de las pistas no molestan. Lo que se eligió suelto, sí hay que decirlo.
  return path.includes("/") ? null : "other";
}

/** Cada canción trae su click: si hay varios, en carpetas distintas, son varias canciones. */
const LEADS = /(^|[^a-z])(clic|clik|metron|claqueta|gu[ií]a|guide|cues?([^a-z]|$))/i;

function songs(bundle: Bundle): Bundle[] {
  const homes = new Set(
    bundle.tracks
      .filter(({ path }) => LEADS.test(last(path).normalize("NFC")))
      .map(({ path }) => folderOf(path)),
  );
  // Una carpeta «Click y guía» al lado de «Baterías» es de la misma canción.
  const apart = [...homes].filter((home) => {
    const inside = bundle.tracks.filter(({ path }) => folderOf(path) === home);
    return inside.some(({ path }) => !LEADS.test(last(path).normalize("NFC")));
  });
  if (apart.length < 2) return [bundle];
  const owner = (path: string) =>
    apart
      .filter((home) => folderOf(path) === home || path.startsWith(`${home}/`))
      .sort((a, b) => b.length - a.length)[0];
  return apart.map((home) => ({
    name: last(home) || bundle.name,
    tracks: bundle.tracks.filter(({ path }) => owner(path) === home),
  }));
}

/** Un MP3 suelto casi siempre dice adentro cómo se llama. Comprimido no se lo puede mirar por partes. */
async function sign(bundle: Bundle) {
  const [only, ...others] = bundle.tracks;
  if (!only || others.length > 0 || only.source.unpacked !== null) return;
  bundle.tags = await readTags(only.source.blob);
}

const tidy = ({ name, tracks }: Bundle): Bundle => ({
  name,
  tracks: tracks.toSorted((a, b) => inOrder.compare(a.path, b.path)),
});

/** Lo que se arrastró, con lo que haya dentro de las carpetas. */
export async function dropped({ items }: DataTransfer): Promise<Chosen[]> {
  // Hay que pedirlo todo ya: cuando termina el evento, el navegador se lo olvida.
  const entries = [...items].map((item) => item.webkitGetAsEntry?.() ?? item.getAsFile());
  const found: Chosen[] = [];
  const walk = async (entry: FileSystemEntry, path: string) => {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) =>
        (entry as FileSystemFileEntry).file(resolve, reject),
      );
      found.push({ path, file });
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {
      // Los da de a tandas, y la última viene vacía.
      const some = await new Promise<FileSystemEntry[]>((resolve, reject) =>
        reader.readEntries(resolve, reject),
      );
      if (some.length === 0) return;
      for (const one of some) await walk(one, `${path}/${one.name}`);
    }
  };
  for (const entry of entries) {
    if (entry instanceof File) found.push({ path: entry.name, file: entry });
    else if (entry) await walk(entry, entry.name);
  }
  return found;
}
