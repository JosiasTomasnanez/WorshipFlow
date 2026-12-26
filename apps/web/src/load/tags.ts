/**
 * Cómo se llama y de quién es una grabación, si el archivo lo lleva anotado adentro. Lo suelen traer las
 * que se compran o se bajan enteras: MP3, M4A y FLAC.
 */
export interface Tags {
  title: string;
  artist: string;
}

/** La tapa del disco va en el mismo lugar que el nombre, y a veces es enorme. */
const LONGEST = 24 << 20;

const read = async (blob: Blob, from: number, length: number) =>
  new Uint8Array(await blob.slice(from, from + length).arrayBuffer());
const text = (bytes: Uint8Array, from = 0, to = bytes.length) =>
  String.fromCharCode(...bytes.subarray(from, to));
const number = (bytes: Uint8Array, at: number, length = 4) =>
  bytes.subarray(at, at + length).reduce((sum, byte) => sum * 256 + byte, 0);
const decode = (bytes: Uint8Array, encoding: string) => new TextDecoder(encoding).decode(bytes);

/** Lo que dice adentro. Si no dice nada, o no se entiende, queda vacío: no hace falta para tocar. */
export async function readTags(blob: Blob): Promise<Tags> {
  const found = await find(blob).catch(() => new Map<string, string>());
  const say = (...names: string[]) =>
    tidy(names.map((name) => found.get(name)).find(Boolean) ?? "");
  return { title: say("title"), artist: say("artist", "band") };
}

/** Hay programas que rellenan con ceros, o que anotan varios autores separados por uno. */
const tidy = (value: string) =>
  value
    .split("\0")
    .map((one) => one.trim())
    .filter(Boolean)
    .join(", ")
    .slice(0, 200);

async function find(blob: Blob): Promise<Map<string, string>> {
  const start = await read(blob, 0, 12);
  if (text(start, 0, 3) === "ID3") return inMp3(blob, start);
  if (text(start, 0, 4) === "fLaC") return inFlac(blob);
  if (text(start, 4, 8) === "ftyp") return inM4a(blob);
  return new Map();
}

const IN_MP3: Record<string, string> = {
  ...{ TIT2: "title", TPE1: "artist", TPE2: "band" },
  // Así se llamaban en la primera versión, que todavía aparece.
  ...{ TT2: "title", TP1: "artist", TP2: "band" },
};

/** De cada byte se usan siete: el que sobra es para que no se confunda con sonido. */
const synced = (bytes: Uint8Array, at: number) =>
  bytes.subarray(at, at + 4).reduce((sum, byte) => sum * 128 + (byte & 0x7f), 0);
/** Por lo mismo, algunos agregan un cero después de cada 255. */
const joined = (bytes: Uint8Array) =>
  bytes.filter((byte, at) => !(byte === 0 && bytes[at - 1] === 0xff));

async function inMp3(blob: Blob, start: Uint8Array): Promise<Map<string, string>> {
  const [version = 0, , flags = 0] = start.subarray(3);
  let bytes = await read(blob, 10, Math.min(synced(start, 6), LONGEST));
  if (flags & 0x80 && version < 4) bytes = joined(bytes);
  const short = version < 3;
  const head = short ? 6 : 10;
  let at = 0;
  if (!short && flags & 0x40) at = version < 4 ? 4 + number(bytes, 0) : synced(bytes, 0);
  const found = new Map<string, string>();
  while (at + head < bytes.length && bytes[at]) {
    const name = IN_MP3[text(bytes, at, at + (short ? 3 : 4))];
    const size = short
      ? number(bytes, at + 3, 3)
      : version < 4
        ? number(bytes, at + 4)
        : synced(bytes, at + 4);
    const from = at + head;
    if (name) {
      const apart = version === 4 && (bytes[at + 9] ?? 0) & 0x02;
      const value = bytes.subarray(from + (apart ? 4 : 0), from + size);
      found.set(name, written(apart ? joined(value) : value));
    }
    at = from + size;
  }
  return found;
}

/** El primer byte dice con qué letras está escrito. */
function written(bytes: Uint8Array): string {
  const [kind] = bytes;
  const rest = bytes.subarray(1);
  if (kind === 1) return decode(rest, rest[0] === 0xfe ? "utf-16be" : "utf-16le");
  if (kind === 2) return decode(rest, "utf-16be");
  return decode(rest, kind === 3 ? "utf-8" : "windows-1252");
}

async function inFlac(blob: Blob): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  let at = 4;
  for (;;) {
    const head = await read(blob, at, 4);
    if (head.length < 4) return found;
    const [kind = 0] = head;
    const size = number(head, 1, 3);
    if ((kind & 0x7f) === 4) {
      const bytes = await read(blob, at + 4, size);
      const view = new DataView(bytes.buffer);
      let from = 4 + view.getUint32(0, true);
      const count = view.getUint32(from, true);
      from += 4;
      for (let n = 0; n < count; n++) {
        const length = view.getUint32(from, true);
        const line = decode(bytes.subarray(from + 4, from + 4 + length), "utf-8");
        const [, name = "", value = ""] = /^([^=]+)=(.*)$/s.exec(line) ?? [];
        const key = name.toLowerCase().replace("albumartist", "band");
        found.set(key, [found.get(key), value].filter(Boolean).join("\0"));
        from += 4 + length;
      }
      return found;
    }
    if (kind & 0x80) return found;
    at += 4 + size;
  }
}

const IN_M4A: Record<string, string> = { "©nam": "title", "©ART": "artist", aART: "band" };

/** Una caja adentro de otra: cuánto mide, cómo se llama y qué tiene. */
function* boxes(bytes: Uint8Array): Generator<[string, Uint8Array]> {
  let at = 0;
  while (at + 8 <= bytes.length) {
    const size = number(bytes, at) || bytes.length - at;
    if (size < 8) return;
    yield [text(bytes, at + 4, at + 8), bytes.subarray(at + 8, at + size)];
    at += size;
  }
}
const inside = (bytes: Uint8Array | undefined, name: string) =>
  bytes && [...boxes(bytes)].find(([one]) => one === name)?.[1];

async function inM4a(blob: Blob): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  let at = 0;
  while (at + 8 <= blob.size) {
    const head = await read(blob, at, 16);
    const [name, long] = [text(head, 4, 8), number(head, 0) === 1];
    const size = long ? number(head, 8, 8) : number(head, 0) || blob.size - at;
    if (size < 8) return found;
    if (name === "moov") {
      if (size > LONGEST) return found;
      const all = await read(blob, at + (long ? 16 : 8), size - (long ? 16 : 8));
      const about = inside(inside(all, "udta"), "meta");
      for (const [key, box] of boxes(inside(about?.subarray(4), "ilst") ?? new Uint8Array())) {
        const value = IN_M4A[key] && inside(box, "data");
        if (value) found.set(IN_M4A[key] as string, decode(value.subarray(8), "utf-8"));
      }
      return found;
    }
    at += size;
  }
  return found;
}
