import type { Deck } from "../audio/deck";
import { type Pad, tonic } from "../audio/pad";
import type { Section, Song } from "../song/demo";
import { barFrames, type Intent, look, QUIET, type View } from "./look";
import {
  type Channel,
  isGuide,
  type Levels,
  levels,
  type Mix,
  type Output,
  sameRoute,
} from "./mix";

/** Segundos que tarda la banda en apagarse para dejar solo el pad. */
const RESCUE_FADE = 1.5;
const FINISH_FADE = 5;
const PAUSE_FADE = 0.12;
/** Bajar la banda es parte de la música, y va despacio. Para volver alcanza con un compás. */
const BAND_DOWN = 4;
const BAND_UP = 2.5;
const PAD_FADE = 3;
/**
 * En Playback se elige una parte con dos toques seguidos. Acá el segundo toque es "ya": sin esta
 * espera, en milisegundos, quien viene de ahí cortaría la parte por la mitad.
 */
const DOUBLE_TAP = 600;

/** Lo que puede hacer quien toca. Cada función es un solo toque. */
export class Stage {
  readonly song: Song;
  readonly #deck: Deck;
  readonly #pad: Pad;
  #intent: Intent = QUIET;
  /** Se pidió "Solo pad": lo próximo es volver a entrar, y tocar una parte alcanza. */
  #rescued = false;
  #asked = Number.NEGATIVE_INFINITY;
  #levels: Levels | null = null;

  constructor(song: Song, deck: Deck, pad: Pad, mix: Mix) {
    this.song = song;
    this.#deck = deck;
    this.#pad = pad;
    song.stems.forEach((stem, index) => {
      if (isGuide(stem.kind)) deck.setGuide(index);
    });
    this.setMix(mix);
  }

  view(): View {
    const intent = { ...this.#intent, pad: this.#pad.note };
    return look(this.song, this.#deck.status(), this.#deck.heardPosition(), intent);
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

  /** Arranca desde la parte elegida, con un compás de cuenta. */
  start() {
    this.#enter(this.#section(this.view().section).start);
  }

  /** Sigue desde el principio del compás donde se había frenado, también con la cuenta. */
  resume() {
    const { section, bar } = this.view();
    this.#enter(this.#section(section).start + bar * barFrames(this.song));
  }

  /** Suena desde ahí sin cuenta, para oír cómo queda algo. */
  listen(position: number) {
    this.#deck.jump(position, "now");
    this.#deck.play();
  }

  /** Frena donde está. */
  pause() {
    this.#deck.stop(PAUSE_FADE, false);
  }

  playPause() {
    const { mode } = this.view();
    if (mode === "playing" || mode === "countIn") this.pause();
    else this.advance();
  }

  rewind() {
    if (this.#stopped()) this.#deck.jump(0, "now");
  }

  /**
   * Tocar una parte es ir ahí. Con la música sonando se espera a que termine la que está; tocarla de
   * nuevo es "ya", en el próximo compás. Con todo parado solo se elige: nada suena sin querer.
   */
  goTo(section: number) {
    const { mode, queued } = this.view();
    const { start } = this.#section(section);
    if (mode === "countIn") {
      // La cuenta sigue corriendo y entra por la parte nueva.
      return this.#deck.jump(start, "now");
    }
    if (mode === "padOnly" && this.#rescued) return this.#enter(start);
    if (mode !== "playing") return this.#deck.jump(start, "now");

    const again = queued?.section === section;
    if (again && (queued.soon || performance.now() - this.#asked < DOUBLE_TAP)) return;
    this.#jump(section, again);
  }

  /** El botón grande y el pedal derecho: siempre para adelante, sin tener que mirar. */
  advance() {
    const { mode, section, following, queued } = this.view();
    if (mode === "waiting" || mode === "padOnly") this.start();
    else if (mode === "paused") this.resume();
    else if (mode === "playing") {
      const target = queued && queued.section !== section ? queued.section : following;
      const already = queued?.soon && queued.section === target;
      if (target !== null && !already) this.#jump(target, true);
    }
  }

  /** Una parte para adelante o para atrás. */
  step(by: 1 | -1) {
    const { mode, section } = this.view();
    const target = this.song.sections[section + by];
    if (!target) return;
    if (mode === "playing") this.#jump(section + by, true);
    else if (mode === "countIn") this.goTo(section + by);
    else this.#deck.jump(target.start, "now");
  }

  /** Una vez más: al terminar, la parte vuelve a empezar y después sigue de largo. */
  again() {
    const { mode, section, queued } = this.view();
    if (mode !== "playing") return;
    if (queued?.section === section) this.cancelJump();
    else this.#jump(section, false);
  }

  cancelJump() {
    this.#deck.cancelJump();
  }

  /** Da vueltas en esta parte hasta que se pida otra cosa. */
  toggleRepeat() {
    const { mode, repeating, section, queued } = this.view();
    if (mode !== "playing" && mode !== "countIn") return;
    if (queued) this.cancelJump();
    this.#deck.repeat(repeating ? null : section);
  }

  /** La banda se va de a poco y queda el click, para seguir tocando sin las pistas. O vuelve. */
  toggleBand() {
    const { mode, lowered } = this.view();
    if (mode !== "playing" && mode !== "countIn") return;
    this.#deck.lowerBand(!lowered, lowered ? BAND_UP : BAND_DOWN);
  }

  /** Si algo sale mal: la banda se apaga, queda el pad en el tono y se elige por dónde volver. */
  padOnly() {
    if (this.#pad.note === null) {
      this.#pad.play(tonic(this.song.key));
      this.#pad.held = false;
    }
    this.#rescued = true;
    if (!this.#stopped()) this.#deck.stop(RESCUE_FADE, false);
  }

  /** Prende el pad en una nota, o lo apaga si ya era esa. Queda así hasta que se lo toque de nuevo. */
  togglePad(note: number) {
    this.#pad.held = this.#pad.note !== note;
    if (this.#pad.held) this.#pad.play(note);
    else this.silencePad();
  }

  silencePad(fade = PAD_FADE) {
    this.#pad.stop(fade);
    this.#pad.held = false;
    this.#rescued = false;
  }

  finish() {
    this.#deck.stop(FINISH_FADE, true);
    this.silencePad(FINISH_FADE);
  }

  /** Se arrepintió de terminar. */
  keepPlaying() {
    this.#deck.play(0);
  }

  /** No espera a que se apague solo. */
  stopNow() {
    this.#deck.stop(PAUSE_FADE, true);
  }

  /** Le pasa al motor solo lo que cambió. */
  setMix(mix: Mix) {
    const next = levels(mix, this.song.stems.length);
    const last = this.#levels;
    const moved = (before: Output | undefined, now: Output) =>
      before?.gain !== now.gain || !sameRoute(before.route, now.route);
    if (last?.master !== next.master) this.#deck.setMaster(next.master);
    if (moved(last?.click, next.click)) this.#deck.setClick(next.click.gain, next.click.route);
    if (moved(last?.pad, next.pad)) this.#pad.setLevel(next.pad.gain, next.pad.route);
    for (const [stem, now] of next.stems.entries()) {
      if (moved(last?.stems[stem], now)) this.#deck.setStem(stem, now.gain, now.route);
    }
    this.#levels = next;
  }

  /** Qué tan fuerte está saliendo un canal, para el medidor. */
  level({ id, stems }: Channel): number {
    if (id === "click") return this.#deck.clickLevel();
    if (id === "pad") return this.#pad.level();
    return Math.max(...stems.map((stem) => this.#deck.stemLevel(stem)));
  }

  /** Lo mismo para cada lado de la salida. El pad va por su cuenta, y puede salir de uno solo. */
  outputLevel(side: 0 | 1): number {
    const { left, right } = (this.#levels as Levels).pad.route;
    const pad = left === side || right === side ? this.#pad.level() : 0;
    return Math.max(this.#deck.outputLevel(side), pad);
  }

  #section(index: number): Section {
    return this.song.sections[index] as Section;
  }

  #stopped(): boolean {
    return this.#deck.status().phase === "stopped";
  }

  #enter(entry: number) {
    this.#intent = { ...this.#intent, soon: false };
    this.#rescued = false;
    this.#deck.jump(entry, "now");
    this.#deck.play(this.song.beatsPerBar);
    // El pad del rescate acompaña la cuenta y se va cuando ya entró la banda.
    if (!this.#pad.held) this.#pad.stop(PAD_FADE, (60 * this.song.beatsPerBar) / this.song.tempo);
  }

  #jump(section: number, soon: boolean) {
    this.#asked = performance.now();
    this.#intent = { ...this.#intent, soon };
    this.#deck.jump(this.#section(section).start, soon ? "bar" : "sectionEnd");
  }
}
