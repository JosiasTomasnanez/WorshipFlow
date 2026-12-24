import type { Deck } from "../audio/deck";
import { type Pad, tonic } from "../audio/pad";
import type { Status } from "../audio/protocol";
import type { Section, Song } from "../song/demo";
import { padded } from "../song/endless";
import { DOUBLE_TAP } from "../ui/press";
import { type Click, PLAIN, sameMarking } from "./click";
import { type Intent, look, QUIET, sectionAt, type View } from "./look";
import {
  type Channel,
  isGuide,
  type Levels,
  levels,
  type Mix,
  type Output,
  sameRoute,
} from "./mix";
import { NO_PAD, type PadPlan } from "./pad-plan";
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
  /** Por dónde se pidió entrar, con cuántos golpes de cuenta, y cuándo. */
  #entrance = { entry: 0, beats: 0, asked: Number.NEGATIVE_INFINITY };
  /** La última parte que se oyó, desde cuándo, y la última vez que algo sonaba. */
  #seen = { section: 0, since: Number.NEGATIVE_INFINITY, playing: Number.NEGATIVE_INFINITY };
  /** Última vez que el equipo dejaba salir sonido. */
  #awake = performance.now();
  #mix: Mix;
  #levels: Levels | null = null;
  #click: Click;
  /** Cuándo empezó el momento espontáneo, y si el pad se prendió para él. */
  #free: { since: number; padded: boolean } | null = null;
  /** El pad suena aunque la mezcla lo calle. */
  #loud = false;
  #plan: PadPlan;
  /** Apagaron a mano el pad que va solo: no vuelve hasta la próxima vez. */
  #refused = false;
  /** Parte sin final con pad en la que se está, y si la canción ya está por terminar. */
  #padPart = -1;
  #closing = false;
  /** Se la está escuchando para ver cómo queda, y no tocando. */
  #trial = false;
  /** La última vez que se le pidió al motor empezar o parar. */
  #ordered = Number.NEGATIVE_INFINITY;

  constructor(song: Song, deck: Deck, pad: Pad, mix: Mix, click = PLAIN, plan = NO_PAD) {
    this.song = song;
    this.#deck = deck;
    this.#pad = pad;
    this.#mix = mix;
    this.#click = click;
    this.#plan = plan;
    this.#mark();
    // La original tampoco es parte de la banda: al bajarla no se va.
    const originals = mix.tracks.flatMap(({ original, stems }) => (original ? stems : []));
    song.stems.forEach(({ kind }, index) => {
      if (isGuide(kind) || originals.includes(index)) deck.setGuide(index);
    });
    this.setMix(mix);
  }

  /** Se consulta en cada cuadro: así se entera de lo que cambia solo. */
  view(): View {
    const now = performance.now();
    if (this.#deck.context.state === "running") this.#awake = now;
    const status = this.#deck.status();
    // La banda volvió, sola con la parte que seguía o porque la subieron.
    if (this.#free && !status.lowered && now - this.#free.since > ANSWER) this.#endFree();
    const intent = {
      ...this.#intent,
      free: this.#free !== null,
      pad: this.#pad.note,
      asleep: now - this.#awake > NAP,
      unreadable: this.#deck.unreadable,
      counted: this.#entrance.beats,
    };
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
    this.#follow(view, now);
    return view;
  }

  /**
   * El pad que va solo: el que acompaña toda la canción, el de las partes que lo llevan y el que queda al
   * terminar. Lo que se hace a mano manda siempre.
   */
  #follow({ mode, ending, section }: View, now: number) {
    const part = this.#section(section);
    const going = (mode === "playing" || mode === "countIn") && !ending;
    const inside = mode === "playing" && going && padded(part);
    if (inside && section !== this.#padPart) this.#refused = false;
    this.#padPart = inside ? section : -1;
    const note = tonic(this.song.key);
    // Lo que se ve todavía puede ser de antes del último pedido.
    if (note === null || now - this.#ordered < ANSWER) return;

    const last = this.#section(this.song.sections.length - 1);
    const over = ending || (mode === "playing" && this.position() >= last.end);
    const closing = this.#plan.after && !this.#trial && over;
    const pad = this.#pad;
    if (inside || closing || (going && this.#plan.along)) {
      if (pad.note === null && !this.#refused) {
        pad.play(note, closing ? FINISH_FADE : undefined);
        pad.auto = true;
      }
    } else if (pad.auto) {
      // Terminó: desde acá es como si lo hubieran dejado prendido.
      if (this.#closing && !going) pad.auto = false;
      else pad.stop(PAD_FADE);
    }
    this.#closing = closing;
    // Donde es lo único que suena se oye siempre, aunque en la mezcla esté callado.
    const alone = inside && part.endless === "pad";
    if (alone || pad.auto) this.#setLoud(alone);
  }

  #look(status: Status, intent: Intent, now: number): View {
    const { entry, beats, asked } = this.#entrance;
    const entered = status.phase === "playing" && !status.ending && status.entry === entry;
    if (status.phase !== "countIn" && !entered && now - asked < ANSWER) {
      // El motor todavía no empezó a contar. La pantalla no lo espera: ya se sabe por dónde se entra.
      const position = entry - beats * beatFrames(this.song, entry);
      const counts = beats > 0;
      const phase = counts ? "countIn" : "playing";
      const soon: Status = { ...status, phase, position, entry, ending: false };
      return look(this.song, soon, counts ? position - 1 : position, intent);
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
    this.#enter(this.#way(section));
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
    this.#trial = true;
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
    if (this.#stopped()) this.#deck.jump(this.#way(0), "now");
  }

  /**
   * Tocar una parte es ir ahí. Con la música sonando se espera a que termine la que está; tocarla de
   * nuevo es "ya", en el próximo compás. Con todo parado solo se elige: nada suena sin querer.
   */
  goTo(section: number) {
    const { mode, ending, section: here, queued } = this.view();
    const way = this.#way(section);
    if (mode === "padOnly") return section === here ? this.start() : this.#enter(way);
    // En la cuenta sigue corriendo, y entra por la parte nueva.
    if (mode !== "playing") return this.#deck.jump(way, "now");
    // Rozar el mapa mientras se apaga no puede traer a la banda de vuelta.
    if (ending) return;
    const again = queued?.section === section;
    if (this.#section(here).endless) {
      if (section !== here && !again) this.#leave(section);
      return;
    }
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
      // El segundo toque de un doble no se arrepiente de lo que pidió el primero.
      if (ending)
        return performance.now() - this.#asked < DOUBLE_TAP ? undefined : this.keepPlaying();
      const chosen = queued !== null && queued.section !== section;
      const target = chosen ? queued.section : following;
      const already = queued?.soon && queued.section === target;
      // Si ya eligió una parte, sabe en cuál está: ese toque no viene de antes.
      if (already || (!chosen && this.#late(view))) return;
      if (target !== null) return this.#onward(section, target);
      // Si la última no tiene final, para adelante es terminar.
      if (this.#section(section).endless) {
        this.#asked = performance.now();
        this.finish();
      }
    } else if (mode === "paused") this.resume();
    // Terminó recién: el toque era para la última parte, no para empezar de nuevo.
    else if (mode === "waiting" && performance.now() - this.#seen.playing < LATE) return;
    else if (mode !== "countIn") this.start();
  }

  /** Una parte para adelante o para atrás. */
  step(by: 1 | -1) {
    const view = this.view();
    const { mode, ending, section } = view;
    if (!this.song.sections[section + by] || ending || this.#late(view)) return;
    if (mode === "playing") this.#onward(section, section + by);
    else this.#deck.jump(this.#way(section + by), "now");
  }

  /** Va a otra parte en el próximo compás. */
  #onward(here: number, target: number) {
    if (this.#section(here).endless) this.#leave(target);
    else this.#jump(target, true);
  }

  /** De una sin final se sale enseguida. Si iba sin click nadie sabe dónde cae el compás: se cuenta. */
  #leave(target: number) {
    if (this.#section(this.#seen.section).endless === "pad") this.#enter(this.#way(target));
    else this.#jump(target, true);
  }

  /** Una vez más: al terminar, la parte vuelve a empezar y después sigue de largo. */
  again() {
    const view = this.view();
    const { mode, ending, section, queued } = view;
    if (mode !== "playing" || ending || this.#section(section).endless) return;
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
    if (this.#section(section).endless || (!repeating && this.#late(view))) return;
    if (queued) this.cancelJump();
    this.#deck.repeat(repeating ? null : section);
  }

  /** La banda se va de a poco y queda el click, para seguir tocando sin las pistas. O vuelve. */
  toggleBand() {
    const { mode, ending, lowered, section } = this.view();
    if ((mode !== "playing" && mode !== "countIn") || ending) return;
    // En una sin final no hay banda para bajar.
    if (this.#section(section).endless && !lowered) return;
    this.#deck.lowerBand(!lowered, lowered ? BAND_UP : BAND_DOWN);
  }

  /**
   * Un momento espontáneo: la parte da vueltas, la banda se va de a poco y queda el pad en el tono de la
   * canción. Otro toque la deja seguir, y la banda vuelve justo con lo que venga. Lo mismo si se toca una
   * parte: es por dónde se quiere que vuelva.
   */
  toggleFree() {
    const view = this.view();
    const { mode, ending, section, following, repeating, queued, free, pad } = view;
    if ((mode !== "playing" && mode !== "countIn") || ending) return;
    if (this.#section(section).endless) return;
    if (free === "in") {
      // Después de la última no viene nada: la banda vuelve cuando esa parte empieza de nuevo. Y a una sin
      // final se va directo: lo que queda sonando de esta volvería de golpe.
      if (following === null) this.#jump(section, false);
      else if (this.#section(following).endless) this.#jump(following, false);
      else this.#deck.repeat(null);
      return;
    }
    if (!repeating && this.#late(view)) return;
    if (queued) this.cancelJump();
    if (!repeating) this.#deck.repeat(section);
    if (free) return;
    const note = tonic(this.song.key);
    const padded = pad === null && note !== null;
    if (padded) {
      // Vuelve a hacer lo que dice la mezcla, si antes hubo un rescate.
      this.#setLoud(false);
      this.#pad.play(note, BAND_DOWN);
    }
    this.#deck.lowerBand(true, BAND_DOWN);
    this.#deck.returnBand();
    this.#free = { since: performance.now(), padded };
  }

  /** Si mientras tanto eligieron otro pad a mano, ese queda. Si no, se va o sigue según lo que venga. */
  #endFree() {
    if (this.#free?.padded && !this.#pad.held) this.#pad.auto = true;
    this.#free = null;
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
    this.#free = null;
    if (this.#pad.note !== note) {
      this.#pad.held &&= this.#pad.note !== null;
      this.#pad.play(note);
    }
    this.#pad.auto = false;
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

  silencePad() {
    this.#refused = true;
    this.#hush(PAD_FADE);
  }

  #hush(fade: number) {
    this.#pad.stop(fade);
    this.#pad.held = false;
    this.#intent = { ...this.#intent, rescued: false };
  }

  /** Qué hace el pad solo en esta canción. Si ya está sonando, se nota enseguida. */
  setPadPlan(plan: PadPlan) {
    this.#plan = plan;
    this.#refused = false;
  }

  finish() {
    const { mode, ending } = this.view();
    if (mode !== "playing" || ending) return;
    this.#stop(FINISH_FADE, true);
    // El que se prendió a mano queda, para la oración o la canción que sigue.
    if (!this.#pad.held && !this.#plan.after) this.#hush(FINISH_FADE);
  }

  /** Se arrepintió de terminar. Si ya terminó no hace nada: volver a empezar lleva su cuenta. */
  keepPlaying() {
    this.#ordered = performance.now();
    this.#deck.keepGoing();
  }

  /** No espera a que se apague solo. */
  stopNow() {
    this.#stop(PAUSE_FADE, true);
  }

  /** Cómo suena el click. Con todo parado se lo hace oír, para saber si quedó como se quería. */
  setClick(click: Click) {
    const before = this.#click;
    this.#click = click;
    if (sameMarking(before, click)) return;
    this.#mark();
    const { mode } = this.view();
    if (mode === "waiting" || mode === "paused") this.#deck.tryClick();
  }

  #mark() {
    const { sound, accent, every, split } = this.#click;
    this.#deck.setMarking({ sound, accent, every, split });
  }

  /** Le pasa al motor solo lo que cambió. */
  setMix(mix: Mix) {
    this.#mix = mix;
    const next = levels(mix, this.song.stems.length, this.#loud);
    const last = this.#levels;
    const moved = (before: Output | undefined, now: Output) =>
      before?.gain !== now.gain || !sameRoute(before.route, now.route);
    const { band, guides } = next.master;
    if (last?.master.band !== band || last.master.guides !== guides) {
      this.#deck.setMaster(band, guides);
    }
    if (moved(last?.click, next.click)) this.#deck.setClick(next.click.gain, next.click.route);
    if (moved(last?.pad, next.pad)) this.#pad.setLevel(next.pad.gain, next.pad.route);
    for (const [stem, now] of next.stems.entries()) {
      if (moved(last?.stems[stem], now)) this.#deck.setStem(stem, now.gain, now.route);
    }
    this.#levels = next;
  }

  /** Qué tan fuerte está saliendo un canal por cada lado, para el medidor. */
  level({ id, stems }: Channel, side: 0 | 1): number {
    if (id === "pad") return this.#padLevel(side);
    if (id === "click") return this.#deck.clickLevel(side);
    return stems.reduce((most, stem) => Math.max(most, this.#deck.stemLevel(stem, side)), 0);
  }

  /** Lo mismo para la salida. El pad va por su cuenta. */
  outputLevel(side: 0 | 1): number {
    return Math.max(this.#deck.outputLevel(side), this.#padLevel(side));
  }

  #padLevel(side: 0 | 1): number {
    const { left, right } = (this.#levels as Levels).pad.route;
    return left === side || right === side ? this.#pad.level() : 0;
  }

  #section(index: number): Section {
    return this.song.sections[index] as Section;
  }

  /** Por dónde se entra a una parte. A una sin final, después de lo que queda sonando de la de antes. */
  #way(index: number): number {
    return this.song.timeline.sections[index]?.again ?? this.#section(index).start;
  }

  #stopped(): boolean {
    return this.#deck.status().phase === "stopped";
  }

  /** La parte cambió sola hace un instante: el toque ya venía en camino, y era para la de antes. */
  #late({ mode, section }: View): boolean {
    if (mode !== "playing" || performance.now() - this.#seen.since > LATE) return false;
    // Si la pantalla se había trabado, el cambio puede ser más viejo de lo que parece.
    const [at, way] = [this.position(), this.#way(section)];
    const inside = at - (at < way ? this.#section(section).start : way);
    return inside < (LATE / 1000) * this.song.timeline.sampleRate;
  }

  #setLoud(loud: boolean) {
    if (this.#loud === loud) return;
    this.#loud = loud;
    this.setMix(this.#mix);
  }

  #stop(fade: number, rewind: boolean) {
    this.#ordered = performance.now();
    this.#intent = { ...this.#intent, pausing: false };
    this.#entrance.asked = Number.NEGATIVE_INFINITY;
    this.#deck.stop(fade, rewind);
  }

  /** Con `keep` vuelve todo como estaba antes de la pausa. */
  #enter(entry: number, keep = false) {
    const into = this.#section(sectionAt(this.song, entry));
    const beats = this.#countIn(entry, into);
    this.#intent = { ...this.#intent, soon: keep && this.#intent.soon, rescued: false };
    this.#ordered = performance.now();
    this.#entrance = { entry, beats, asked: this.#ordered };
    this.#trial = false;
    this.#refused &&= keep;
    this.#deck.enter(entry, beats, keep);
    if (this.#pad.note === null || this.#pad.held || (keep && this.#free)) return;
    // Si donde se entra también va el pad, es el mismo: no se corta para empezar de nuevo.
    if (this.#plan.along || padded(into)) {
      this.#pad.auto = true;
      return;
    }
    // El del rescate acompaña la cuenta y se va cuando ya entró la banda.
    const counted = (beats * beatFrames(this.song, entry)) / this.song.timeline.sampleRate;
    this.#pad.stop(PAD_FADE, counted);
  }

  /** Con cuántos golpes se entra por ahí. */
  #countIn(entry: number, into: Section): number {
    // En una sin final no hay banda que tenga que entrar junta.
    if (into.endless) return 0;
    const { beatsPerBar } = this.song;
    // Después de un rescate, o de una parte sin click, siempre se cuenta: es la única manera de que vuelvan
    // todos juntos.
    const lost = this.#intent.rescued || this.#section(this.#seen.section).endless === "pad";
    const bars = Math.max(this.#click.count, lost ? 1 : 0);
    // Si la parte se adelanta un compás entero, con uno solo de cuenta no habría desde dónde seguirla.
    const early = into.start === entry ? into.early : 0;
    return beatsPerBar * (bars > 0 && early >= beatsPerBar ? Math.max(2, bars) : bars);
  }

  #jump(section: number, soon: boolean) {
    this.#asked = performance.now();
    this.#intent = { ...this.#intent, soon };
    // A la que sigue se llega como está escrito, con el final de esta sonando un compás más.
    const flows = section === this.#seen.section + 1 && !this.#free;
    const target = flows ? this.#section(section).start : this.#way(section);
    this.#deck.jump(target, soon ? "bar" : "sectionEnd");
  }
}
