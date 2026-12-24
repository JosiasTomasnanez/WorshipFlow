import type { Deck } from "../audio/deck";
import { type Pad, tonic } from "../audio/pad";
import type { Status } from "../audio/protocol";
import type { Section, Song } from "../song/demo";
import { DOUBLE_TAP } from "../ui/press";
import { type Intent, look, QUIET, type View } from "./look";
import {
  type Channel,
  isGuide,
  type Levels,
  levels,
  type Mix,
  type Output,
  sameRoute,
} from "./mix";
import { barStart, beatFrames } from "./pulse";

/** Segundos que tarda la banda en apagarse para dejar solo el pad. */
const RESCUE_FADE = 1.5;
const FINISH_FADE = 5;
const PAUSE_FADE = 0.12;
/** Bajar la banda es parte de la música, y va despacio. Para volver alcanza con un compás. */
const BAND_DOWN = 4;
const BAND_UP = 2.5;
const PAD_FADE = 3;
/** Milisegundos que puede tardar el motor en atender un pedido. */
const ANSWER = 200;
/** Un toque que llega hasta este rato después de que algo cambió solo, era para lo de antes. */
const LATE = 500;
/** Al encender el audio, o con un aviso corto, el equipo puede tardar esto en hacerlo sonar. */
const NAP = 1000;

/** Lo que puede hacer quien toca. Cada función es un solo toque. */
export class Stage {
  readonly song: Song;
  readonly #deck: Deck;
  readonly #pad: Pad;
  #intent: Intent = QUIET;
  #asked = Number.NEGATIVE_INFINITY;
  /** Por dónde se pidió entrar, y cuándo. */
  #entrance = { entry: 0, asked: Number.NEGATIVE_INFINITY };
  /** La última parte que se oyó, desde cuándo, y la última vez que algo sonaba. */
  #seen = { section: 0, since: Number.NEGATIVE_INFINITY, playing: Number.NEGATIVE_INFINITY };
  /** Última vez que el equipo dejaba salir sonido. */
  #awake = performance.now();
  #mix: Mix;
  #levels: Levels | null = null;
  /** El pad suena aunque la mezcla lo calle. */
  #loud = false;

  constructor(song: Song, deck: Deck, pad: Pad, mix: Mix) {
    this.song = song;
    this.#deck = deck;
    this.#pad = pad;
    this.#mix = mix;
    song.stems.forEach((stem, index) => {
      if (isGuide(stem.kind)) deck.setGuide(index);
    });
    this.setMix(mix);
  }

  /** Se consulta en cada cuadro: así se entera de lo que cambia solo. */
  view(): View {
    const now = performance.now();
    if (this.#deck.context.state === "running") this.#awake = now;
    const intent = {
      ...this.#intent,
      pad: this.#pad.note,
      asleep: now - this.#awake > NAP,
      unreadable: this.#deck.unreadable,
    };
    const status = this.#deck.status();
    const view = this.#look(status, intent, now);
    if (intent.asleep && !this.#intent.asleep && status.phase !== "stopped") {
      // La banda siguió sola: cuando el sonido vuelva, que no vuelva la pista por cualquier lado.
      this.#deck.stop(0, false);
    }
    this.#intent = { ...this.#intent, asleep: intent.asleep };
    if (view.mode === "playing") this.#seen.playing = now;
    if (view.section !== this.#seen.section) {
      this.#seen.section = view.section;
      this.#seen.since = view.mode === "playing" ? now : Number.NEGATIVE_INFINITY;
    }
    return view;
  }

  #look(status: Status, intent: Intent, now: number): View {
    const { entry, asked } = this.#entrance;
    const still = status.phase === "stopped" || status.ending;
    if (still && now - asked < ANSWER) {
      // El motor todavía no empezó a contar. La pantalla no lo espera: ya se sabe por dónde se entra.
      const position = entry - this.song.beatsPerBar * beatFrames(this.song, entry);
      const soon: Status = { ...status, phase: "countIn", position, entry, ending: false };
      return look(this.song, soon, position - 1, intent);
    }
    return look(this.song, status, this.#deck.heardPosition(), intent);
  }

  /** Cuadro que se está oyendo. */
  position(): number {
    return this.#deck.heardPosition();
  }

  /** Vuelve a sonar si el sistema había pausado el audio. */
  wake() {
    const { context } = this.#deck;
    // Durante una llamada no se puede: se prueba de nuevo con el próximo toque.
    if (context.state !== "running") context.resume().catch(() => {});
  }

  /** Arranca desde el principio de la parte elegida, con su cuenta. */
  start() {
    const { section, repeating } = this.view();
    this.#enter(this.#section(section).start);
    // Si se perdieron en una parte que se repetía, al volver se sigue repitiendo.
    if (repeating) this.#deck.repeat(section);
  }

  /** Sigue desde el principio del compás donde se había frenado, también con la cuenta. */
  resume() {
    const { section, bar } = this.view();
    this.#enter(barStart(this.song, this.#section(section), bar), true);
  }

  /** Suena desde ahí sin cuenta, para oír cómo queda algo. */
  listen(position: number) {
    this.#deck.jump(position, "now");
    // Puede haber quedado baja de cuando se estaba tocando.
    this.#deck.lowerBand(false, 0);
    this.#deck.play();
  }

  /** Frena donde está. */
  pause() {
    this.#stop(PAUSE_FADE, false);
    this.#intent = { ...this.#intent, pausing: true };
  }

  playPause() {
    const { mode, ending } = this.view();
    if (mode === "countIn" || (mode === "playing" && !ending)) this.pause();
    else this.advance();
  }

  rewind() {
    if (this.#stopped()) this.#deck.jump(this.#section(0).start, "now");
  }

  /**
   * Tocar una parte es ir ahí. Con la música sonando se espera a que termine la que está; tocarla de
   * nuevo es "ya", en el próximo compás. Con todo parado solo se elige: nada suena sin querer.
   */
  goTo(section: number) {
    const { mode, ending, section: here, queued } = this.view();
    const { start } = this.#section(section);
    if (mode === "padOnly") return section === here ? this.start() : this.#enter(start);
    // En la cuenta sigue corriendo, y entra por la parte nueva.
    if (mode !== "playing") return this.#deck.jump(start, "now");
    // Rozar el mapa mientras se apaga no puede traer a la banda de vuelta.
    if (ending) return;
    const again = queued?.section === section;
    const double = performance.now() - this.#asked < DOUBLE_TAP;
    if (section === here) {
      if (!double) this.again();
      return;
    }
    // El segundo toque es "ya": quien viene de Playback cortaría la parte por la mitad sin querer.
    if (again && (queued.soon || double)) return;
    this.#jump(section, again);
  }

  /** El botón grande y el pedal derecho: siempre para adelante, sin tener que mirar. */
  advance() {
    const view = this.view();
    const { mode, ending, section, following, queued } = view;
    if (mode === "playing") {
      if (ending) return this.keepPlaying();
      const target = queued && queued.section !== section ? queued.section : following;
      const already = queued?.soon && queued.section === target;
      if (target !== null && !already && !this.#late(view)) this.#jump(target, true);
    } else if (mode === "paused") this.resume();
    // Terminó recién: el toque era para la última parte, no para empezar de nuevo.
    else if (mode === "waiting" && performance.now() - this.#seen.playing < LATE) return;
    else if (mode !== "countIn") this.start();
  }

  /** Una parte para adelante o para atrás. */
  step(by: 1 | -1) {
    const view = this.view();
    const { mode, ending, section } = view;
    const target = this.song.sections[section + by];
    if (!target || ending || this.#late(view)) return;
    if (mode === "playing") this.#jump(section + by, true);
    else this.#deck.jump(target.start, "now");
  }

  /** Una vez más: al terminar, la parte vuelve a empezar y después sigue de largo. */
  again() {
    const view = this.view();
    const { mode, ending, section, queued } = view;
    if (mode !== "playing" || ending) return;
    if (queued?.section === section) this.cancelJump();
    else if (!this.#late(view)) this.#jump(section, false);
  }

  cancelJump() {
    this.#deck.cancelJump();
  }

  /** Da vueltas en esta parte hasta que se pida otra cosa. */
  toggleRepeat() {
    const view = this.view();
    const { mode, ending, repeating, section, queued } = view;
    if ((mode !== "playing" && mode !== "countIn") || ending) return;
    if (!repeating && this.#late(view)) return;
    if (queued) this.cancelJump();
    this.#deck.repeat(repeating ? null : section);
  }

  /** La banda se va de a poco y queda el click, para seguir tocando sin las pistas. O vuelve. */
  toggleBand() {
    const { mode, ending, lowered } = this.view();
    if ((mode !== "playing" && mode !== "countIn") || ending) return;
    this.#deck.lowerBand(!lowered, lowered ? BAND_UP : BAND_DOWN);
  }

  /**
   * El pad en el tono de la canción. Con la banda sonando es para cuando algo sale mal: se apaga todo lo
   * demás y se elige por dónde volver.
   */
  padOnly() {
    const note = tonic(this.song.key) ?? this.#pad.note;
    // Sin saber el tono no hay con qué quedarse, salvo que ya haya uno prendido a mano.
    if (note === null) return;
    // Es lo único que va a quedar: tiene que oírse, y en este tono aunque se haya prendido otro a mano.
    this.#setLoud(true);
    if (this.#pad.note !== note) {
      this.#pad.held &&= this.#pad.note !== null;
      this.#pad.play(note);
    }
    if (this.#stopped()) return;
    this.#stop(RESCUE_FADE, false);
    this.#intent = { ...this.#intent, rescued: true };
  }

  /** Prende el pad en una nota, o lo apaga si ya era esa. Queda así hasta que se lo toque de nuevo. */
  togglePad(note: number) {
    if (this.#pad.note === note) return this.silencePad();
    if (!this.#intent.rescued) this.#setLoud(false);
    this.#pad.held = true;
    this.#pad.play(note);
  }

  silencePad(fade = PAD_FADE) {
    this.#pad.stop(fade);
    this.#pad.held = false;
    this.#intent = { ...this.#intent, rescued: false };
  }

  finish() {
    const { mode, ending } = this.view();
    if (mode !== "playing" || ending) return;
    this.#stop(FINISH_FADE, true);
    // El que se prendió a mano queda, para la oración o la canción que sigue.
    if (!this.#pad.held) this.silencePad(FINISH_FADE);
  }

  /** Se arrepintió de terminar. Si ya terminó no hace nada: volver a empezar lleva su cuenta. */
  keepPlaying() {
    this.#deck.keepGoing();
  }

  /** No espera a que se apague solo. */
  stopNow() {
    this.#stop(PAUSE_FADE, true);
  }

  /** Le pasa al motor solo lo que cambió. */
  setMix(mix: Mix) {
    this.#mix = mix;
    const next = levels(mix, this.song.stems.length, this.#loud);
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
    if (id === "pad") return this.#pad.level();
    const deck = this.#deck;
    const loudest = (side: number) =>
      id === "click"
        ? deck.clickLevel(side)
        : Math.max(...stems.map((stem) => deck.stemLevel(stem, side)));
    return Math.max(loudest(0), loudest(1));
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

  /** La parte cambió sola hace un instante: el toque ya venía en camino, y era para la de antes. */
  #late({ mode, section }: View): boolean {
    if (mode !== "playing" || performance.now() - this.#seen.since > LATE) return false;
    // Si la pantalla se había trabado, el cambio puede ser más viejo de lo que parece.
    const inside = this.position() - this.#section(section).start;
    return inside < (LATE / 1000) * this.song.timeline.sampleRate;
  }

  #setLoud(loud: boolean) {
    if (this.#loud === loud) return;
    this.#loud = loud;
    this.setMix(this.#mix);
  }

  #stop(fade: number, rewind: boolean) {
    this.#intent = { ...this.#intent, pausing: false };
    this.#entrance.asked = Number.NEGATIVE_INFINITY;
    this.#deck.stop(fade, rewind);
  }

  /** Con `keep` vuelve todo como estaba antes de la pausa. */
  #enter(entry: number, keep = false) {
    this.#intent = { ...this.#intent, soon: keep && this.#intent.soon, rescued: false };
    this.#entrance = { entry, asked: performance.now() };
    const { beatsPerBar, sections, timeline } = this.song;
    // Si la parte se adelanta un compás entero, con uno solo de cuenta no habría desde dónde seguirla.
    const early = sections.find((section) => section.start === entry)?.early ?? 0;
    const beats = early >= beatsPerBar ? beatsPerBar * 2 : beatsPerBar;
    this.#deck.enter(entry, beats, keep);
    // El pad del rescate acompaña la cuenta y se va cuando ya entró la banda.
    const counted = (beats * beatFrames(this.song, entry)) / timeline.sampleRate;
    if (!this.#pad.held) this.#pad.stop(PAD_FADE, counted);
  }

  #jump(section: number, soon: boolean) {
    this.#asked = performance.now();
    this.#intent = { ...this.#intent, soon };
    this.#deck.jump(this.#section(section).start, soon ? "bar" : "sectionEnd");
  }
}
