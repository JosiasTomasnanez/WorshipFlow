import { EngineHost, type EngineSetup } from "./engine-host";
import { apart, type Command, type Timed } from "./protocol";
import { Receiver } from "./relay";

// Lo que existe solo en el hilo de audio y TypeScript no trae.
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(
  name: string,
  processor: new (options: { processorOptions: EngineSetup }) => AudioWorkletProcessor,
): void;

/** `MessagePort` es para hablar con el lector cuando no se puede compartir memoria. */
export type Message = Command | Timed | MessagePort | "close";
/** Lo que cuenta el motor: que se cayó, que ya se fue, o en qué anda si no se puede compartir memoria. */
export type News = ArrayBuffer | "dead" | "gone";

registerProcessor(
  "worshipflow",
  class extends AudioWorkletProcessor {
    readonly #host: EngineHost;
    readonly #receiver: Receiver | null;
    #closed = false;

    constructor({ processorOptions: setup }: { processorOptions: EngineSetup }) {
      super();
      this.#receiver = apart(setup.buffers) ? new Receiver(setup.buffers, this.port) : null;
      this.#host = new EngineHost({ ...setup, buffers: this.#receiver?.buffers ?? setup.buffers });
      this.port.onmessage = ({ data }: MessageEvent<Message>) => {
        if (data === "close") this.#close();
        else if (data instanceof MessagePort) this.#receiver?.connect(data);
        else if ("at" in data) this.#host.run(data.command, data.at);
        else this.#host.run(data);
      };
    }

    process(_inputs: Float32Array[][], outputs: Float32Array[][]) {
      if (this.#closed) {
        // Con esto y el `false`, el navegador lo suelta. Si nunca llega a contestarlo, lo guarda para siempre.
        this.port.postMessage("gone" satisfies News);
        this.port.close();
        return false;
      }
      this.#host.process(outputs[0] as Float32Array[], currentTime);
      this.#receiver?.tell();
      if (this.#host.dead) {
        this.port.postMessage("dead" satisfies News);
        this.#close();
      }
      return true;
    }

    #close() {
      if (this.#closed) return;
      this.#closed = true;
      this.#receiver?.close();
    }
  },
);
