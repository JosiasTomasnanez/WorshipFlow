/**
 * Para las pruebas: el motor y el lector de verdad, compilados como en el navegador.
 *
 * Acá los dos se turnan en un solo hilo, así el resultado es siempre el mismo. La prueba con hilos
 * reales está en `e2e/`.
 */
import { readFileSync } from "node:fs";
import type { Song } from "../song/demo";
import { EngineHost } from "./engine-host";
import { MediaHost, type OpenFile } from "./media-host";
import {
  allocate,
  type Command,
  encodeOrder,
  type Route,
  readStatus,
  type SharedBuffers,
  type Speech,
  type Status,
  type Timeline,
} from "./protocol";
import { Receiver, Sender, update } from "./relay";

export const built = (name: string) => {
  const bytes = readFileSync(new URL(`./wasm/${name}`, import.meta.url));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer;
};
const engineWasm = built("engine.wasm");
export const mediaModule = new WebAssembly.Module(built("media.wasm"));
/** Los sonidos con los que toca la banda. */
export const instruments = () => new Uint8Array(built("instruments.bin"));

/** Un archivo que está solo en la memoria. */
export class MemoryFile implements OpenFile {
  bytes = new Uint8Array(0);
  broken = false;

  getSize() {
    return this.bytes.length;
  }

  read(to: Uint8Array, { at }: { at: number }) {
    if (this.broken) throw new Error("se desconectó");
    const part = this.bytes.subarray(at, at + to.length);
    to.set(part);
    return part.length;
  }

  write(from: Uint8Array, { at }: { at: number }) {
    if (at + from.length > this.bytes.length) {
      const bigger = new Uint8Array(at + from.length);
      bigger.set(this.bytes);
      this.bytes = bigger;
    }
    this.bytes.set(from, at);
    return from.length;
  }

  flush() {}
  close() {}
}

export const BLOCK = 128;
const STEREO: Route = { left: 0, right: 1 };

/** El motor arranca un cruce antes del primer golpe, para que el ataque suene entero. */
export const RUN_UP = 441;

/** Mensajes entre hilos que tardan en llegar, algunos más que otros, pero siempre en orden. */
export class Mail {
  readonly #waiting: { days: number; deliver(): void }[] = [];
  #sent = 0;

  /** Las dos puntas de un canal. Lo que se entrega con el mensaje deja de ser de quien lo mandó. */
  channel(): [MessagePort, MessagePort] {
    type End = { onmessage: ((event: { data: unknown }) => void) | null };
    const ends: [End, End] = [{ onmessage: null }, { onmessage: null }];
    const port = (mine: End, other: End) =>
      Object.assign(mine, {
        postMessage: (message: unknown, transfer: Transferable[] = []) => {
          const data = structuredClone(message, { transfer });
          this.#waiting.push({
            days: this.#sent++ % 3,
            deliver: () => other.onmessage?.({ data }),
          });
        },
        close: () => {
          mine.onmessage = null;
        },
      }) as unknown as MessagePort;
    return [port(...ends), port(ends[1], ends[0])];
  }

  deliver() {
    for (const letter of this.#waiting) letter.days--;
    while (this.#waiting[0] && this.#waiting[0].days < 0) this.#waiting.shift()?.deliver();
  }
}

interface RigOptions {
  /** La memoria que dejó otra canción. */
  audio?: ArrayBufferLike;
  /** Cada hilo con la suya, y mensajes en el medio. */
  mail?: Mail | undefined;
  /** Qué hora es cuando se la abre, en segundos. */
  time?: number;
  speech?: Speech;
  /** Cuántos canales tiene la salida. */
  outputs?: number;
}

/** Todo el camino del audio, avanzando de a un bloque. */
export class Rig {
  /** Lo que ve la pantalla. */
  readonly buffers: SharedBuffers;
  readonly engine: EngineHost;
  media: MediaHost;
  readonly out: Float32Array[];
  /** Solo si cada hilo tiene su propia memoria. */
  apart: { mail: Mail; sender: Sender; receiver: Receiver } | null = null;
  readonly #files: MemoryFile[];
  readonly #timeline: Timeline;
  time: number;

  constructor(
    files: MemoryFile[],
    { timeline }: Pick<Song, "timeline">,
    { audio, mail, time = 0, speech, outputs = 2 }: RigOptions = {},
  ) {
    this.time = time;
    this.out = Array.from({ length: outputs }, () => new Float32Array(BLOCK));
    this.#files = files;
    this.#timeline = timeline;
    if (mail) {
      this.buffers = allocate(files.length, outputs, ArrayBuffer, new ArrayBuffer(0));
      const [engineSide, screenSide] = mail.channel();
      const [readerSide, towardsReader] = mail.channel();
      const receiver = new Receiver(structuredClone(this.buffers), engineSide);
      this.engine = new EngineHost({
        wasm: engineWasm,
        buffers: receiver.buffers,
        timeline,
        speech,
      });
      screenSide.onmessage = ({ data }) => update(this.buffers, data);
      const copy = structuredClone(this.buffers);
      const sender = new Sender(readerSide, copy);
      this.media = new MediaHost(mediaModule, files, copy, sender);
      receiver.connect(towardsReader);
      this.apart = { mail, sender, receiver };
    } else {
      this.buffers = allocate(files.length, outputs, SharedArrayBuffer, audio);
      const { buffers } = this;
      this.engine = new EngineHost({ wasm: engineWasm, buffers, timeline, speech });
      this.media = new MediaHost(mediaModule, files, buffers);
    }
    this.media.open(encodeOrder(timeline));
    this.run({ type: "click", gain: 0, route: STEREO });
    this.blocks(1);
    while (this.prepare());
    this.blocks(1);
  }

  /** El lector se cayó y viene otro, que no sabe nada de lo anterior. */
  replaceReader() {
    if (this.apart) {
      const { mail, sender, receiver } = this.apart;
      sender.close();
      const [readerSide, towardsReader] = mail.channel();
      const copy = structuredClone(this.buffers);
      const other = new Sender(readerSide, copy);
      this.media = new MediaHost(mediaModule, this.#files, copy, other);
      receiver.connect(towardsReader);
      this.apart = { mail, receiver, sender: other };
    } else {
      this.media = new MediaHost(mediaModule, this.#files, this.buffers);
    }
    this.media.open(encodeOrder(this.#timeline));
  }

  /** Un paso del lector, si puede. */
  prepare(): boolean {
    this.apart?.mail.deliver();
    return (this.apart?.sender.free ?? true) && this.media.step();
  }

  run(...commands: Command[]) {
    for (const command of commands) this.engine.run(command);
  }

  /** Avanza y devuelve lo más fuerte que salió por cada lado. */
  blocks(count: number, steps = 2) {
    const peaks: [number, number] = [0, 0];
    for (let n = 0; n < count; n++) {
      this.engine.process(this.out, this.time);
      this.apart?.receiver.tell();
      this.apart?.mail.deliver();
      this.time += BLOCK / this.#timeline.sampleRate;
      for (let step = 0; step < steps && this.prepare(); step++);
      for (const side of [0, 1] as const) {
        for (const sample of this.out[side] as Float32Array) {
          peaks[side] = Math.max(peaks[side], Math.abs(sample));
        }
      }
    }
    return peaks;
  }

  /** Lo que sale por la izquierda en los próximos bloques, o por otro canal. */
  record(count: number, channel = 0): number[] {
    const heard: number[] = [];
    for (let n = 0; n < count; n++) {
      this.blocks(1);
      heard.push(...(this.out[channel] as Float32Array));
    }
    return heard;
  }

  status(): Status {
    return readStatus(this.buffers) as Status;
  }

  /** Lo que sabe el propio motor, sin esperar a que lo cuente. */
  engineStatus(): Status {
    return readStatus(this.apart?.receiver.buffers ?? this.buffers) as Status;
  }
}

/** Una pista del himno de ejemplo, en su versión corta. */
export function renderDemo(stem: number, length: number): MemoryFile {
  const file = new MemoryFile();
  const frames = new MediaHost(mediaModule, [file]).renderDemo(stem, true);
  if (frames !== length) throw new Error(`La pista ${stem} salió de otro largo: ${frames}`);
  return file;
}
