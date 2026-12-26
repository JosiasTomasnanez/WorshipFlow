import { crc32 } from "./crc";
import type { OpenFile } from "./media-host";
import { openFile, removeFile, storageError, storedFile } from "./storage";

/** Una pista para cargar: un archivo elegido, o el pedazo de un ZIP donde está. */
export interface Incoming {
  blob: Blob;
  /** Si el ZIP la trae comprimida, cuánto ocupa abierta. */
  unpacked: number | null;
}

/** Solo existe en un hilo aparte: lee sin tener que esperar una promesa. */
declare const FileReaderSync: new () => { readAsArrayBuffer(blob: Blob): ArrayBuffer };

/** Cada lectura le cuesta al navegador un viaje a otro proceso: conviene traer de a bastante. */
export const BLOCK = 1 << 20;

/** Un archivo que solo se lee. No se copia entero a la memoria, porque puede ser enorme. */
class Chosen implements OpenFile {
  readonly #blob: Blob;
  readonly #size: number;
  readonly #reader = new FileReaderSync();
  #block = new Uint8Array(0);
  #from = 0;

  /** `size` es lo que ocupa entero, si lo que se tiene es solo el principio. */
  constructor(blob: Blob, size = blob.size) {
    this.#blob = blob;
    this.#size = size;
  }

  getSize() {
    return this.#size;
  }

  read(to: Uint8Array, { at }: { at: number }): number {
    let done = 0;
    while (done < to.length && at + done < this.#blob.size) {
      const wanted = at + done;
      if (wanted < this.#from || wanted >= this.#from + this.#block.length) {
        this.#from = wanted;
        const piece = this.#blob.slice(wanted, wanted + BLOCK);
        this.#block = new Uint8Array(this.#reader.readAsArrayBuffer(piece));
        if (this.#block.length === 0) break;
      }
      const part = this.#block.subarray(wanted - this.#from).subarray(0, to.length - done);
      to.set(part, done);
      done += part.length;
    }
    return done;
  }

  write(): number {
    throw new Error("este archivo no se toca");
  }

  flush() {}
  close() {}
}

/** Algo que ya está en la memoria, para leerlo como un archivo. */
export const inMemory = (bytes: Uint8Array): OpenFile => ({
  getSize: () => bytes.length,
  read(to, { at }) {
    const part = bytes.subarray(at, at + to.length);
    to.set(part);
    return part.length;
  },
  write() {
    throw new Error("este archivo no se toca");
  },
  flush() {},
  close() {},
});

/** Una pista guardada, solo para leerla. Se puede aunque esté sonando. */
export const openShared = async (name: string): Promise<OpenFile> =>
  new Chosen(await storedFile(name));

/** El comienzo de un archivo comprimido: alcanza para saber qué es. */
const HEAD = 1 << 18;

export const TEMPORARY = "temporal-";

/** Abre una pista nueva. Con `whole` en falso puede venir solo el principio. */
export async function openIncoming(
  { blob, unpacked }: Incoming,
  { whole, near = "nueva" }: { whole: boolean; near?: string },
): Promise<OpenFile> {
  if (unpacked === null) return new Chosen(blob);
  const plain = blob.stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = (plain as ReadableStream<Uint8Array<ArrayBuffer>>).getReader();
  if (!whole) {
    const parts: Uint8Array<ArrayBuffer>[] = [];
    for (let size = 0; size < HEAD; ) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      size += value.length;
    }
    reader.cancel().catch(() => {});
    return new Chosen(new Blob(parts), unpacked);
  }

  // Para leer una pista hay que poder ir y venir por el archivo, así que primero se la descomprime.
  const name = `${TEMPORARY}${near}`;
  const file = await openFile(name, true);
  const close = () => {
    file.close();
    void removeFile(name);
  };
  let at = 0;
  try {
    for (;;) {
      // Un ZIP cortado o dañado falla acá: lo que se llegó a sacar sirve igual, y va a figurar como roto.
      const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
      if (done || !value) break;
      write(file, value, at);
      at += value.length;
    }
  } catch (error) {
    close();
    throw storageError(error);
  }
  return { ...bound(file), close };
}

function write(file: OpenFile, bytes: Uint8Array, at: number) {
  for (let done = 0; done < bytes.length; ) {
    const written = file.write(bytes.subarray(done), { at: at + done });
    // Con el equipo lleno, algunos navegadores no fallan: escriben de menos.
    if (written <= 0) throw new DOMException("no entra", "QuotaExceededError");
    done += written;
  }
}

/** Cuánto ocupa un archivo, y la suma para saber si es el mismo. */
export interface Summed {
  size: number;
  crc: number;
}

/** Guarda una pista tal como viene, sin leer qué dice. Si llega cortada, la suma va a dar otra cosa. */
export async function bring(
  { blob, unpacked }: Incoming,
  to: string,
  onProgress: (part: number) => void,
): Promise<Summed> {
  const plain =
    unpacked === null
      ? blob.stream()
      : blob.stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const reader = (plain as ReadableStream<Uint8Array>).getReader();
  const all = unpacked ?? blob.size;
  const file = await openFile(to, true);
  let [size, crc] = [0, 0];
  try {
    for (;;) {
      const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
      if (done || !value) break;
      // Dice que ocupa mucho menos de lo que ocupa: no se le llena el equipo por eso.
      if (size + value.length > all) break;
      write(file, value, size);
      size += value.length;
      crc = crc32(value, crc);
      onProgress(size / all);
    }
    file.flush();
    return { size, crc };
  } catch (error) {
    throw storageError(error);
  } finally {
    reader.cancel().catch(() => {});
    file.close();
  }
}

/** Los archivos del navegador solo aceptan sus funciones llamadas desde ellos mismos. */
const bound = (file: OpenFile): OpenFile => ({
  getSize: () => file.getSize(),
  read: (to, options) => file.read(to, options),
  write: (from, options) => file.write(from, options),
  flush: () => file.flush(),
  close: () => file.close(),
});
