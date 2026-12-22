import { type Deck, STEREO } from "../audio/deck";
import type { Pad } from "../audio/pad";
import type { Route } from "../audio/protocol";
import type { Song } from "../song/demo";
import { type Intent, look, type View } from "./look";

/** Segundos que tarda la banda en apagarse para dejar solo el pad. */
const RESCUE_FADE = 1.5;
const FINISH_FADE = 5;

/** Una perilla de la mezcla. */
export interface Channel {
  id: string;
  name: string;
  gain: number;
  route: Route;
}

const GROUPS: Record<string, string> = {
  drums: "Batería",
  bass: "Bajo",
  guitar: "Guitarras",
  keys: "Teclas",
  strings: "Cuerdas",
  voices: "Coros",
};

/** Lo que puede hacer quien toca. Cada función es un solo toque. */
export class Stage {
  readonly song: Song;
  readonly #deck: Deck;
  readonly #pad: Pad;
  #intent: Intent = { padOnly: false, entry: 0, soon: false };

  constructor(song: Song, deck: Deck, pad: Pad) {
    this.song = song;
    this.#deck = deck;
    this.#pad = pad;
    for (const channel of this.channels()) this.setChannel(channel);
    // El motor ya marca el click: con el del multitrack se oiría doble.
    song.stems.forEach((stem, index) => {
      if (stem.kind === "click") deck.setStem(index, 0);
    });
  }

  view(): View {
    return look(this.song, this.#deck.status(), this.#deck.heardPosition(), this.#intent);
  }

  /** Cuadro que se está oyendo. */
  position(): number {
    return this.#deck.heardPosition();
  }

  /** Vuelve a sonar si el sistema había pausado el audio. */
  wake() {
    const { context } = this.#deck;
    if (context.state !== "running") void context.resume();
  }

  start() {
    this.#enter(0);
  }

  /**
   * Tocar una parte es ir ahí. Con la música sonando se espera a que termine la que está; tocarla
   * de nuevo es "ya", en el próximo compás.
   */
  goTo(section: number) {
    const { mode, queued } = this.view();
    if (mode === "playing") return this.#jump(section, queued?.section === section);
    if (mode !== "countIn") return this.#enter(section);
    // La cuenta sigue corriendo y entra por la parte nueva.
    this.#intent.entry = section;
    this.#deck.jump(this.song.sections[section]?.start ?? 0, "now");
  }

  /** Lo que hace el pedal derecho: siempre para adelante, sin tener que mirar. */
  advance() {
    const { mode, section } = this.view();
    if (mode === "waiting") this.start();
    else if (mode === "padOnly") this.#enter(section);
    else this.next();
  }

  /** Sigue con la parte que viene, sin esperar a que termine esta. */
  next() {
    const { mode, next } = this.view();
    if (mode === "playing" && next !== null) this.#jump(next, true);
  }

  cancelJump() {
    this.#deck.cancelJump();
  }

  toggleRepeat() {
    const { mode, repeating, section } = this.view();
    if (mode === "playing" || mode === "countIn") this.#deck.repeat(repeating ? null : section);
  }

  /** Si algo sale mal: la banda se apaga, queda el pad en el tono y se elige por dónde volver. */
  padOnly() {
    this.#pad.play(this.song.key);
    this.#deck.stop(RESCUE_FADE, false);
    this.#intent.padOnly = true;
  }

  silencePad() {
    this.#pad.stop(3);
    this.#intent.padOnly = false;
    this.#deck.stop(RESCUE_FADE, true);
  }

  finish() {
    this.#deck.stop(FINISH_FADE, true);
    this.#pad.stop(FINISH_FADE);
  }

  /** Se arrepintió de terminar. */
  keepPlaying() {
    this.#deck.play(0);
  }

  /** Las perillas: un grupo de instrumentos por fila, más el click y el pad. */
  channels(): Channel[] {
    const kinds = new Set(this.song.stems.map((stem) => stem.kind));
    const groups = Object.entries(GROUPS).filter(([kind]) => kinds.has(kind));
    return [["click", "Click"], ["pad", "Pad"], ...groups].map(([id, name]) => ({
      id: id as string,
      name: name as string,
      gain: id === "click" || id === "pad" ? 0.7 : 1,
      route: STEREO,
    }));
  }

  setChannel({ id, gain, route }: Channel) {
    if (id === "click") return this.#deck.setClick(gain, route);
    if (id === "pad") return this.#pad.setLevel(gain, route);
    for (const [index, stem] of this.song.stems.entries()) {
      if (stem.kind === id) this.#deck.setStem(index, gain, route);
    }
  }

  #enter(section: number) {
    const { song } = this;
    const bar = (song.beatsPerBar * 60) / song.tempo;
    this.#intent = { padOnly: false, entry: section, soon: false };
    this.#deck.jump(song.sections[section]?.start ?? 0, "now");
    this.#deck.play(song.beatsPerBar);
    // El pad acompaña la cuenta y se va cuando ya entró la banda.
    this.#pad.stop(3, bar);
  }

  #jump(section: number, soon: boolean) {
    this.#intent.soon = soon;
    this.#deck.jump(this.song.sections[section]?.start ?? 0, soon ? "bar" : "sectionEnd");
  }
}
