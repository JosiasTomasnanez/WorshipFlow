/** Lo que se puede sacar del nombre de un ZIP, una carpeta o un archivo. */
export interface Label {
  title: string;
  credits: string;
  key: string | null;
  bpm: number | null;
}

const EXTENSION = /\.[a-z0-9]{1,5}$/i;
/** Lo que agregan Google Drive y el navegador al bajarlo. */
const DOWNLOAD = /-\d{8}T\d{6}Z(-\d+)*$|\s*\(\d+\)$/;

const BPM =
  /(?:^|[^\d.,])(\d{2,3}(?:[.,]\d{1,2})?)\s*[-_]?\s*bpm(?![a-z])|bpm\s*[-_:=]?\s*(\d{2,3}(?:[.,]\d{1,2})?)/i;
const isTempo = (bpm: number) => bpm >= 30 && bpm <= 300;

/** Palabras que dicen qué es el archivo y no cómo se llama la canción. */
const FILLER =
  /(?<![\p{L}\d])(multi[\s-]?tracks?(\.com)?|multipistas?|stems?|secuencias?(\.com)?|pistas?|tracks|wav|mp3|m4a|flac|aiff?|zip|\d+([.,]\d+)?\s*k?hz|(16|24|32)\s*-?\s*bits?)(?![\p{L}\d])/giu;

/** Los que ponen solos el navegador, Drive, WhatsApp o la compu al juntar archivos. No los eligió nadie. */
const AUTOMATIC =
  /^(drive[\s-]download|downloads?|descargas?|archivos?|archives?|files?|audios?|documentos?|carpeta( nueva)?|nueva carpeta|(new )?folder|untitled( folder)?|sin t[ií]tulo|doc-\d{8}-wa\d+)([\s-]?\d+| comprimidos?)?$/i;

const NOTES: Record<string, string> = {
  do: "C",
  re: "D",
  mi: "E",
  fa: "F",
  sol: "G",
  la: "A",
  si: "B",
};
const LETTER_KEY = /^([A-G])\s?(#|b|♯|♭|sharp|flat)?\s*(m|min|minor|menor|maj|major|mayor)?$/;
const SPOKEN_KEY =
  /^(do|re|mi|fa|sol|la|si)\s?(#|b|♯|♭|sostenido|bemol)?\s*(m|min|minor|menor|maj|major|mayor)?$/i;
const CALLED_KEY = /^(?:original\s+)?(?:key|tono|tonalidad)(?:\s+(?:of|de|original))?\s*[:=]?\s*/i;

/** «Fa#m», «F# minor» y «F♯m» son «F#m». */
function keyIn(text: string): string | null {
  const [, note = "", accidental = "", mode = ""] =
    LETTER_KEY.exec(text) ?? SPOKEN_KEY.exec(text) ?? [];
  if (!note) return null;
  const sign = /^(#|♯|s)/i.test(accidental) ? "#" : accidental ? "b" : "";
  return `${NOTES[note.toLowerCase()] ?? note}${sign}${/^(m|min|minor|menor)$/i.test(mode) ? "m" : ""}`;
}

/** Título, autor, tono y tempo, si el nombre los dice. Si no habla de la canción, el título queda vacío. */
export function label(name: string): Label {
  let text = clean(name).replace(DOWNLOAD, "").replace(AUTOMATIC, "");
  const [found, before, after] = BPM.exec(text) ?? [];
  let bpm = found ? Number((before ?? after ?? "").replace(",", ".")) : null;
  if (found) text = text.replace(found, " | ");
  text = text.replace(FILLER, " ");

  let key: string | null = null;
  const parts: string[] = [];
  for (const part of split(text)) {
    const inner = part.replace(CALLED_KEY, "");
    const whole = keyIn(inner);
    // «Digno, tono Re» o «Digno en D». Suelto no alcanza: «Vive en mí» no dice el tono.
    const [ending, tail = ""] =
      /\s+(?:(?:key|tono)(?:\s+(?:of|de))?\s+(\S+)|(?:en|in)\s+[A-G][#b♯♭]?m?)$/i.exec(part) ?? [];
    const told = ending ? (keyIn(tail) ?? keyIn(ending.trim().replace(/^\S+\s+/, ""))) : null;
    const number = /^\d{2,3}([.,]\d{1,2})?$/.test(part) ? Number(part.replace(",", ".")) : null;
    if (whole) key ??= whole;
    else if (told) {
      key ??= told;
      parts.push(part.slice(0, -(ending as string).length));
    } else if (number !== null && key && !bpm && isTempo(number)) bpm = number;
    else parts.push(part);
  }
  const [title = "", ...credits] = parts.map((part) => cased(part, true));
  return {
    title,
    credits: credits.join(" · "),
    key,
    bpm: bpm && isTempo(bpm) ? bpm : null,
  };
}

/** El nombre como vino. Para cuando no hay de dónde sacar el título: por lo menos se sabe cuál es. */
export const asNamed = (name: string) => cased(clean(name), true);

function clean(name: string): string {
  const base = name
    .normalize("NFC")
    .slice(name.normalize("NFC").lastIndexOf("/") + 1)
    .replace(EXTENSION, (end) => (/\d$/.test(end) && !/^\.mp[34]$/i.test(end) ? end : ""));
  const spaced = /\s/.test(base) ? base : base.replaceAll("+", " ");
  return spaced.replaceAll("_", " ").replace(/\s+/g, " ").trim();
}

/** Los pedazos de un nombre: lo que separan un guion o un paréntesis. */
function split(text: string): string[] {
  // «cuan-grande-es-dios» son palabras, y «HowGreat-Autor-C-76.00» son pedazos.
  const words = !/\s/.test(text.trim()) && text === text.toLowerCase();
  const tight = (text.match(/\S-\S/g) ?? []).length;
  const spaced = words ? text.replaceAll("-", " ") : text;
  const parts = spaced.split(
    tight > 1 && !words ? /[-–—|·()[\]{}]/ : /\s[-–—]+|[-–—]+\s|[|·()[\]{}]/,
  );
  return parts
    .map((part) => (glued(text) ? apart(part) : part).replace(/^[\s.,-]+|[\s,-]+$/g, ""))
    .filter((part) => /[\p{L}\d]/u.test(part));
}

/** «CuanGrandeEsDios» se lee mejor con espacios. */
const apart = (text: string) => text.replace(/(\p{Ll})(?=\p{Lu})/gu, "$1 ");
const glued = (text: string) =>
  !/\s/.test(text.trim()) && (text.match(/\p{Ll}\p{Lu}/gu) ?? []).length > 1;

/**
 * Todo en mayúsculas ocupa mucho y se lee peor. En una pista las palabras cortas son siglas, como EG, y
 * quedan. En un título son «de» o «por».
 */
function cased(text: string, isTitle = false): string {
  if (/\p{Ll}/u.test(text)) {
    return /\p{Lu}/u.test(text) ? text : text.replace(/\p{L}/u, (first) => first.toUpperCase());
  }
  return text.replace(/\p{L}+/gu, (word, at: number) => {
    if (word.length > 3 || (isTitle && at === 0)) return word[0] + word.slice(1).toLowerCase();
    return isTitle ? word.toLowerCase() : word;
  });
}

const LONGEST = 40;
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Cómo se llama cada pista, sin lo que se repite en todas. */
export function trackNames(paths: readonly string[], title = ""): string[] {
  let names = paths.map(clean);
  const numbered = names.filter((name) => /^\d{1,3}(?!\d)/.test(name)).length;
  // «12 cuerdas» no es la pista número doce, salvo que todas empiecen con un número.
  if (numbered > names.length * 0.6) {
    names = names.map((name) => name.replace(/^\d{1,3}(?!\d)[\s._)-]*(?=.*\p{L})/u, ""));
  }
  if (names.length > 2) names = withoutCommon(withoutCommon(names, 1), -1);
  const song = plain(title);
  names = names.map((name) => {
    const at = song.length > 2 ? plain(name).indexOf(song) : -1;
    const rest = at < 0 ? name : `${name.slice(0, at)} ${name.slice(at + title.length)}`;
    const bare = rest
      .replace(BPM, " ")
      .replace(/^[\s._–—-]+|[\s._–—-]+$/g, "")
      .replace(/\s+/g, " ");
    return bare || name;
  });
  const folders = paths.map((path) => clean(path.slice(0, Math.max(0, path.lastIndexOf("/")))));
  const times = (name: string, all: readonly string[]) =>
    all.filter((one) => plain(one) === plain(name)).length;
  // «Baterías/L» y «Teclas/L»: ahí el nombre lo pone la carpeta.
  names = names.map((name, index) =>
    times(name, names) > 1 && new Set(folders).size > 1 && folders[index]
      ? `${cased(folders[index])} ${name}`
      : name,
  );
  const seen = new Map<string, number>();
  return names.map((name, index) => {
    const called = /^\d*$/.test(name) ? `Pista ${name || index + 1}` : cased(name);
    const short = called.slice(0, LONGEST).trim();
    const again = (seen.get(plain(short)) ?? 0) + 1;
    seen.set(plain(short), again);
    return again > 1 ? `${short} (${again})` : short;
  });
}

/** Saca las palabras que todas tienen adelante, o atrás, siempre que a cada una le quede algo. */
function withoutCommon(names: readonly string[], side: 1 | -1): string[] {
  const words = names.map((name) => {
    const all = name.split(/(?<=[\s–—-])(?=[^\s–—-])/);
    return side === 1 ? all : all.reverse();
  });
  const [first = []] = words;
  let shared = 0;
  const word = (list: readonly string[], at: number) =>
    plain(list[at] ?? "").replace(/[\s–—-]+$/, "");
  while (
    shared < first.length &&
    words.every((list) => list.length > shared && word(list, shared) === word(first, shared))
  ) {
    shared++;
  }
  const rest = words.map((list) => {
    const left = list.slice(shared);
    return (side === 1 ? left : left.reverse()).join("").trim();
  });
  // Si lo que queda es solo un número, lo que se repite era el nombre: «EG 1», «EG 2».
  return rest.every((name) => /\p{L}/u.test(name)) ? rest : [...names];
}

/** El título, cuando se eligieron sueltas: lo que se repite al principio de todas. Una sola es la canción entera. */
export function sharedTitle(paths: readonly string[]): string {
  const names = paths.map(clean);
  const [first = ""] = names;
  if (names.length === 1) return first;
  if (names.length < 3) return "";
  const short = withoutCommon(names, 1)[0] ?? first;
  const title = first.slice(0, first.length - short.length).replace(/[\s._–—-]+$/, "");
  return title.replace(/\d+/g, "").trim().length > 2 ? title : "";
}
