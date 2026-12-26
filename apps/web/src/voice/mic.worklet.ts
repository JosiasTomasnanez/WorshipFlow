/** Le pasa a la página lo que entra por el micrófono, de a pedazos. */

// Lo que existe solo en el hilo de audio y TypeScript no trae.
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void;

/** Unas 40 veces por segundo: el medidor se mueve parejo y la página no se llena de mensajes. */
const SIZE = 1024;

registerProcessor(
  "mic",
  class extends AudioWorkletProcessor {
    #block = new Float32Array(SIZE);
    #filled = 0;

    process([input]: Float32Array[][]) {
      const samples = input?.[0];
      if (!samples) return true;
      for (let at = 0; at < samples.length; ) {
        const piece = samples.subarray(at, at + SIZE - this.#filled);
        this.#block.set(piece, this.#filled);
        at += piece.length;
        this.#filled += piece.length;
        if (this.#filled < SIZE) continue;
        this.port.postMessage(this.#block, [this.#block.buffer]);
        this.#block = new Float32Array(SIZE);
        this.#filled = 0;
      }
      return true;
    }
  },
);

export {};
