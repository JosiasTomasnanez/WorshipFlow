import { type Grain, type Texture, texture } from "./pad-texture";

/** Qué notas hay que armar. */
export interface PadRequest {
  grain: Grain;
  zones: readonly number[];
}

/** Arma las notas de un pad. Va aparte porque lleva un rato, y la pantalla tiene que seguir andando. */
self.onmessage = ({ data: { grain, zones } }: MessageEvent<PadRequest>) => {
  for (const zone of zones) {
    const note: Texture = texture(grain, zone);
    self.postMessage(note, { transfer: note.map(({ buffer }) => buffer) });
  }
  self.close();
};
