/** Junta archivos en un ZIP sin comprimirlos: ya lo están, y así ninguno se copia a la memoria. */

export interface Packed {
  /** Con sus carpetas, separadas por barras. */
  path: string;
  content: Blob;
  /** Su suma, para saber del otro lado si llegó entero. */
  crc: number;
}

/** Lo más que entra en un ZIP común. Los más grandes no se abren en todos lados. */
export const LARGEST = 0xffff_ffff;

const LOCAL = 30;
const ENTRY = 46;
const END = 22;
/** Los nombres van en UTF-8: si no, las tildes llegan mal. */
const UTF8 = 0x800;
/** De qué versión de ZIP hace falta: la primera que tiene carpetas. */
const NEEDS = 20;

const block = (size: number, write: (view: DataView) => void) => {
  const bytes = new Uint8Array(size);
  write(new DataView(bytes.buffer));
  return bytes;
};

/** La fecha como la guardaba MS-DOS: de a dos segundos y desde 1980. */
const stamp = (date: Date) => ({
  time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
  day: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
});

/** Cuánto va a ocupar, antes de armarlo. */
export function packedSize(files: readonly { path: string; size: number }[]): number {
  return files.reduce((sum, { path, size }) => {
    const name = new TextEncoder().encode(path).length;
    return sum + LOCAL + ENTRY + 2 * name + size;
  }, END);
}

export function zip(files: readonly Packed[], now: Date): Blob {
  const { time, day } = stamp(now);
  const parts: BlobPart[] = [];
  const index: BlobPart[] = [];
  let at = 0;
  let indexed = 0;
  for (const { path, content, crc } of files) {
    const name = new TextEncoder().encode(path);
    const from = at;
    /** Lo mismo va antes de cada archivo y en el índice, corrido dos bytes. */
    const describe = (view: DataView, shift: number) => {
      view.setUint16(shift, NEEDS, true);
      view.setUint16(shift + 2, UTF8, true);
      view.setUint16(shift + 6, time, true);
      view.setUint16(shift + 8, day, true);
      view.setUint32(shift + 10, crc, true);
      view.setUint32(shift + 14, content.size, true);
      view.setUint32(shift + 18, content.size, true);
      view.setUint16(shift + 22, name.length, true);
    };
    const local = block(LOCAL, (view) => {
      view.setUint32(0, 0x0403_4b50, true);
      describe(view, 4);
    });
    const entry = block(ENTRY, (view) => {
      view.setUint32(0, 0x0201_4b50, true);
      view.setUint16(4, NEEDS, true);
      describe(view, 6);
      view.setUint32(42, from, true);
    });
    parts.push(local, name, content);
    index.push(entry, name);
    at += LOCAL + name.length + content.size;
    indexed += ENTRY + name.length;
  }
  const end = block(END, (view) => {
    view.setUint32(0, 0x0605_4b50, true);
    view.setUint16(8, files.length, true);
    view.setUint16(10, files.length, true);
    view.setUint32(12, indexed, true);
    view.setUint32(16, at, true);
  });
  return new Blob([...parts, ...index, end], { type: "application/zip" });
}
