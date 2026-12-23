/**
 * Mira qué hay en un ZIP sin abrirlo: el índice está al final, y dice dónde empieza cada archivo. Así se
 * puede cargar uno de varios gigas en un celu.
 */
import type { Incoming } from "../audio/incoming";

export interface ZipEntry {
  /** Con sus carpetas, separadas por barras. */
  path: string;
  source: Incoming;
}

export type ZipProblem =
  /** Le falta el final: casi siempre es una descarga que se cortó. */
  | "cut"
  /** Pide contraseña. */
  | "locked"
  /** Está comprimido de una forma que no se conoce. */
  | "strange";

export class ZipError extends Error {
  readonly problem: ZipProblem;

  constructor(problem: ZipProblem) {
    super(`zip: ${problem}`);
    this.problem = problem;
  }
}

const END = 0x0605_4b50;
const END_64 = 0x0606_4b50;
const LOCATOR_64 = 0x0706_4b50;
const ENTRY = 0x0201_4b50;
const LOCAL = 0x0403_4b50;

/** Lo que ocupa el cierre, y lo más largo que puede ser el comentario que lo sigue. */
const END_BYTES = 22;
const LONGEST_COMMENT = 0xffff;
/** Con más índice que esto no es un ZIP de pistas. */
const LONGEST_INDEX = 64 << 20;

const STORED = 0;
const DEFLATED = 8;

const read = async (blob: Blob, from: number, length: number) => {
  const bytes = await blob.slice(from, from + length).arrayBuffer();
  if (bytes.byteLength < length) throw new ZipError("cut");
  return new DataView(bytes);
};

/** Son números de 64 bits, pero ningún archivo llega a donde se perdería la cuenta. */
const long = (view: DataView, at: number) => Number(view.getBigUint64(at, true));

/** Dónde está el índice, y cuántos archivos tiene. */
async function findIndex(blob: Blob) {
  const length = Math.min(blob.size, END_BYTES + LONGEST_COMMENT);
  const from = blob.size - length;
  const tail = await read(blob, from, length);
  let at = length - END_BYTES;
  while (at >= 0 && tail.getUint32(at, true) !== END) at--;
  if (at < 0) throw new ZipError("cut");
  const index = {
    count: tail.getUint16(at + 10, true),
    size: tail.getUint32(at + 12, true),
    from: tail.getUint32(at + 16, true),
  };
  // Si no entra en esos números, los de verdad están en otro cierre, un poco antes.
  const full = index.count === 0xffff || index.size === 0xffff_ffff || index.from === 0xffff_ffff;
  if (full && at >= 20 && tail.getUint32(at - 20, true) === LOCATOR_64) {
    const end = await read(blob, long(tail, at - 20 + 8), 56);
    if (end.getUint32(0, true) !== END_64) throw new ZipError("cut");
    return { count: long(end, 32), size: long(end, 40), from: long(end, 48) };
  }
  return index;
}

/** Los archivos de un ZIP que le interesen a quien pregunta. */
export async function unzip(blob: Blob, wanted: (path: string) => boolean): Promise<ZipEntry[]> {
  const { count, size, from } = await findIndex(blob);
  if (size > LONGEST_INDEX) throw new ZipError("strange");
  const index = await read(blob, from, size);
  const found: ZipEntry[] = [];
  let at = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > size || index.getUint32(at, true) !== ENTRY) throw new ZipError("cut");
    const flags = index.getUint16(at + 8, true);
    const method = index.getUint16(at + 10, true);
    const [nameLength, extraLength, commentLength] = [28, 30, 32].map((offset) =>
      index.getUint16(at + offset, true),
    ) as [number, number, number];
    const name = new Uint8Array(index.buffer, at + 46, nameLength);
    const path = decodeName(name, (flags & 0x800) !== 0).replaceAll("\\", "/");
    const place = sizes(index, at, at + 46 + nameLength, extraLength);
    at += 46 + nameLength + extraLength + commentLength;
    if (path.endsWith("/") || !wanted(path)) continue;
    if (flags & 1) throw new ZipError("locked");
    if (method !== STORED && method !== DEFLATED) throw new ZipError("strange");

    // El nombre se repite antes de cada archivo, y ahí puede ocupar otra cosa.
    const local = await read(blob, place.header, 30);
    if (local.getUint32(0, true) !== LOCAL) throw new ZipError("cut");
    const start = place.header + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    if (start + place.packed > blob.size) throw new ZipError("cut");
    found.push({
      path,
      source: {
        blob: blob.slice(start, start + place.packed),
        unpacked: method === DEFLATED ? place.unpacked : null,
      },
    });
  }
  return found;
}

/** Cuánto ocupa un archivo y dónde está. Los números que no entran en 32 bits van aparte, en orden. */
function sizes(index: DataView, at: number, extra: number, extraLength: number) {
  const place = {
    unpacked: index.getUint32(at + 24, true),
    packed: index.getUint32(at + 20, true),
    header: index.getUint32(at + 42, true),
  };
  for (let field = extra; field + 4 <= extra + extraLength; ) {
    const [id, length] = [index.getUint16(field, true), index.getUint16(field + 2, true)];
    if (id === 1) {
      let value = field + 4;
      for (const key of ["unpacked", "packed", "header"] as const) {
        if (place[key] !== 0xffff_ffff || value + 8 > field + 4 + length) continue;
        place[key] = long(index, value);
        value += 8;
      }
    }
    field += 4 + length;
  }
  return place;
}

/** Las letras con tilde como las escribe el ZIP de Windows en español, desde la 0x80. */
const WINDOWS =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´";

function decodeName(name: Uint8Array, marked: boolean): string {
  try {
    // Una Mac escribe así aunque no lo avise.
    return new TextDecoder("utf-8", { fatal: !marked }).decode(name);
  } catch {
    return Array.from(name, (code) =>
      code < 0x80 ? String.fromCharCode(code) : (WINDOWS[code - 0x80] ?? "_"),
    ).join("");
  }
}
