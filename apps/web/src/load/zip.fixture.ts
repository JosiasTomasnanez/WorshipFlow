/** Un ZIP hecho a mano, para las pruebas. */
import { deflateRawSync } from "node:zlib";

export interface Item {
  /** El nombre ya escrito como lo guarda el ZIP. */
  name: string | Uint8Array;
  content: string | Uint8Array;
  packed?: boolean;
  flags?: number;
  method?: number;
}

const bytes = (text: string | Uint8Array) =>
  typeof text === "string" ? new TextEncoder().encode(text) : text;

/** Arma un ZIP a mano. Con `long`, los números van en el lugar de los archivos de más de 4 GB. */
export function zipped(items: readonly Item[], { long = false, comment = "" } = {}): Blob {
  const parts: Uint8Array[] = [];
  const index: Uint8Array[] = [];
  let at = 0;
  const push = (to: Uint8Array[], size: number, write: (view: DataView) => void) => {
    const block = new Uint8Array(size);
    write(new DataView(block.buffer));
    to.push(block);
    return size;
  };
  for (const { name, content, packed = false, flags = 0, method = packed ? 8 : 0 } of items) {
    const title = bytes(name);
    const plain = bytes(content);
    const data = packed ? new Uint8Array(deflateRawSync(plain)) : plain;
    const from = at;
    // Acá el nombre va seguido de un agregado que en el índice no está.
    at += push(parts, 30, (view) => {
      view.setUint32(0, 0x04034b50, true);
      view.setUint16(26, title.length, true);
      view.setUint16(28, 5, true);
    });
    parts.push(title, new Uint8Array(5), data);
    at += title.length + 5 + data.length;
    const extra = long ? 28 : 0;
    push(index, 46, (view) => {
      view.setUint32(0, 0x02014b50, true);
      view.setUint16(8, flags, true);
      view.setUint16(10, method, true);
      view.setUint32(20, long ? 0xffffffff : data.length, true);
      view.setUint32(24, long ? 0xffffffff : plain.length, true);
      view.setUint16(28, title.length, true);
      view.setUint16(30, extra, true);
      view.setUint32(42, long ? 0xffffffff : from, true);
    });
    index.push(title);
    if (long) {
      push(index, extra, (view) => {
        view.setUint16(0, 1, true);
        view.setUint16(2, 24, true);
        view.setBigUint64(4, BigInt(plain.length), true);
        view.setBigUint64(12, BigInt(data.length), true);
        view.setBigUint64(20, BigInt(from), true);
      });
    }
  }
  const size = index.reduce((sum, block) => sum + block.length, 0);
  const end: Uint8Array[] = [];
  if (long) {
    push(end, 56, (view) => {
      view.setUint32(0, 0x06064b50, true);
      view.setBigUint64(32, BigInt(items.length), true);
      view.setBigUint64(40, BigInt(size), true);
      view.setBigUint64(48, BigInt(at), true);
    });
    push(end, 20, (view) => {
      view.setUint32(0, 0x07064b50, true);
      view.setBigUint64(8, BigInt(at + size), true);
    });
  }
  push(end, 22, (view) => {
    view.setUint32(0, 0x06054b50, true);
    view.setUint16(10, long ? 0xffff : items.length, true);
    view.setUint32(12, long ? 0xffffffff : size, true);
    view.setUint32(16, long ? 0xffffffff : at, true);
    view.setUint16(20, comment.length, true);
  });
  return new Blob([...parts, ...index, ...end, comment] as BlobPart[]);
}
