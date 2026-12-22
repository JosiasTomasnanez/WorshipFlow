import { EngineHost, type EngineSetup } from "./engine-host";
import type { Command } from "./protocol";

// Lo que existe solo en el hilo de audio y TypeScript no trae.
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(
  name: string,
  processor: new (options: { processorOptions: EngineSetup }) => AudioWorkletProcessor,
): void;

registerProcessor(
  "worshipflow",
  class extends AudioWorkletProcessor {
    readonly #host: EngineHost;
    #closed = false;

    constructor({ processorOptions }: { processorOptions: EngineSetup }) {
      super();
      this.#host = new EngineHost(processorOptions);
      this.port.onmessage = ({ data }: MessageEvent<Command | "close">) => {
        if (data === "close") this.#closed = true;
        else this.#host.run(data);
      };
    }

    process(_inputs: Float32Array[][], outputs: Float32Array[][]) {
      this.#host.process(outputs[0] as Float32Array[], currentTime);
      return !this.#closed;
    }
  },
);
