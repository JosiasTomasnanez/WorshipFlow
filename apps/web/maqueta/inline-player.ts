import { Deck } from "../src/audio/deck";
import { EngineHost } from "../src/audio/engine-host";
import { MediaHost, type OpenFile } from "../src/audio/media-host";
import {
  allocate,
  type Command,
  encodeOrder,
  type SharedBuffers,
  type Timeline,
} from "../src/audio/protocol";
import engineUrl from "../src/audio/wasm/engine.wasm?url";
import mediaUrl from "../src/audio/wasm/media.wasm?url";
import type { Song } from "../src/song/demo";
import { speechFor } from "../src/voice/speech";

/** Cuadros por bloque: unos 46 milisegundos. */
const BLOCK = 2048;

/** Un archivo ya descargado, leído como si estuviera en el disco. */
const inMemory = (bytes: Uint8Array): OpenFile => ({
  getSize: () => bytes.length,
  read(to, { at }) {
    const part = bytes.subarray(at, at + to.length);
    to.set(part);
    return part.length;
  },
  write: () => 0,
  flush() {},
  close() {},
});

interface Parts {
  context: AudioContext;
  timeline: Timeline;
  buffers: SharedBuffers;
  engine: EngineHost;
  media: MediaHost;
  speaks: boolean;
}

/**
 * El mismo motor y el mismo lector que la app, pero todo en un solo hilo.
 *
 * La página donde se muestra la maqueta no permite compartir memoria entre hilos. Para tocar en
 * vivo no sirve, porque cualquier demora de la pantalla se oye; para probar los botones, sí.
 */
export class InlinePlayer extends Deck {
  readonly #engine: EngineHost;
  readonly #output: ScriptProcessorNode;

  private constructor({ context, timeline, buffers, engine, media, speaks }: Parts) {
    super(context, timeline, buffers);
    this.speaks = speaks;
    this.#engine = engine;
    this.#output = context.createScriptProcessor(BLOCK, 0, 2);
    this.#output.onaudioprocess = ({ outputBuffer, playbackTime }) => {
      engine.process(
        [outputBuffer.getChannelData(0), outputBuffer.getChannelData(1)],
        playbackTime,
      );
      // Se repone enseguida lo que se acaba de usar, con un tope para no trabar la pantalla.
      const until = performance.now() + 12;
      while (performance.now() < until && media.step());
    };
    this.#output.connect(context.destination);
  }

  static async open(context: AudioContext, song: Song, stems: readonly Uint8Array[]) {
    const { timeline } = song;
    const [wasm, module, speech] = await Promise.all([
      fetch(engineUrl).then((response) => response.arrayBuffer()),
      fetch(mediaUrl)
        .then((response) => response.arrayBuffer())
        .then((bytes) => WebAssembly.compile(bytes)),
      speechFor(context, song),
    ]);
    const buffers = allocate(stems.length, 2, ArrayBuffer);
    const media = new MediaHost(module, stems.map(inMemory), buffers);
    media.open(encodeOrder(timeline));
    const engine = new EngineHost({ wasm, buffers, timeline, speech });
    const speaks = speech !== undefined;
    return new InlinePlayer({ context, timeline, buffers, engine, media, speaks });
  }

  close() {
    this.#output.onaudioprocess = null;
    this.#output.disconnect();
  }

  protected send(command: Command, at?: number) {
    this.#engine.run(command, at);
  }
}
