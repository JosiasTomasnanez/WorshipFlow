import type { Program } from "./program";
import type { Stage } from "./stage";

/** Lo que se hace con la canción que suena: desde este equipo, o desde el de otro por el wifi. */
export type SongHands = Pick<
  Stage,
  | ("start" | "advance" | "playPause" | "pause" | "rewind" | "wake")
  | ("goTo" | "step" | "again" | "cancelJump" | "toggleRepeat")
  | ("toggleBand" | "toggleFree" | "padOnly" | "silencePad")
  | ("finish" | "keepPlaying" | "stopNow")
>;

/** Y con el repertorio del que es parte. */
export type ListHands = Pick<
  Program,
  | ("at" | "next" | "previous" | "running" | "sounding")
  | ("pick" | "goTo" | "passNow" | "cancel" | "link")
>;
