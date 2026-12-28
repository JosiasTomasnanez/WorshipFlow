import type { Deck } from "../audio/deck";
import type { Pad } from "../audio/pad";
import type { Status, Timecode } from "../audio/protocol";
import type { Section, Song } from "../song/demo";
import { padded } from "../song/endless";
import { tonic } from "../song/key";
import { DOUBLE_TAP } from "../ui/press";
import { type Click, PLAIN, sameMarking, swells } from "./click";
import { type Intent, look, QUIET, type Source, sectionAt, type View } from "./look";
import {
  type Channel,
  isGuide,
  type Levels,
  levels,
  type Mix,
  type Output,
  sameRoute,
} from "./mix";
import { NO_PAD, type PadPlan, soundOf } from "./pad-plan";
import { barAt, barStart, beatFrames } from "./pulse";

/** Segundos que tarda la banda en apagarse para dejar solo el pad. */
const RESCUE_FADE = 1.5;
const FINISH_FADE = 5;
export const PAUSE_FADE = 0.12;
/** Bajar la banda es parte de la música, y va despacio. Para volver alcanza con un compás. */
const BAND_DOWN = 4;
const BAND_UP = 2.5;
const PAD_FADE = 3;
/** Milisegundos que puede tardar el motor en atender un pedido, además de la tanda que ya está calculando. */
const ANSWER = 200;
/** Un toque que llega hasta este rato después de que algo cambió solo, era para lo de antes. */
const LATE = 500;
/** Al encender el audio, o con un aviso corto, el equipo puede tardar esto en hacerlo sonar. */
const NAP = 1000;
/** Lo que tarda en irse un pad que choca con la banda, en segundos. */
const SWIFT = 1;
/** Cuánto antes de un compás el click pasa de una canción a la otra, en segundos: entre golpe y golpe. */
const JUST_BEFORE = 0.05;

/** Lo que una canción le pide al pad. */
type Hand = Pick<
  Pad,
  | ("held" | "auto" | "loud" | "key" | "sound" | "note")
  | ("play" | "renew" | "stop" | "setLevel" | "level")
>;

/** El pad es uno solo, y lo maneja la canción que se está tocando. Para las demás, este no hace nada. */
const nobody = (): Hand => ({
  ...{ held: false, auto: false, loud: false, key: "", sound: "warm", note: null },
  play() {},
  renew() {},
  stop() {},
  setLevel() {},
  level: () => 0,
});

/** Lo que se le pidió al motor y todavía no se le ve hecho. */
interface Hope {
  since: number;
  /** Ya contestó. */
  met: (status: Status) => boolean;
  /** Cómo va a estar apenas lo haga. */
  as: (status: Status) => Status;
}

/** Lo que puede hacer quien toca. Cada función es un solo toque. */
export class Stage {
  readonly song: Song;
  /** Terminó sola, o la terminaron. Mientras no vuelva a empezar. */
  over: "alone" | "asked" | null = null;
  /**
   * Qué es ir para adelante cuando a la canción no le quedan más partes. Le dice si la que suena no termina
   * sola, y contesta si había algo.
   */
  beyond: ((endless: boolean) => boolean) | null = null;
  /** Se pidió algo que cambia por dónde sigue la canción, o que deje de sonar (`stops`). */
  onAct: ((stops: boolean) => void) | null = null;
  /** De dónde salió lo último que se mostró. */
  shown: Source | null = null;
  readonly #deck: Deck;
  #pad: Hand;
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
  #plan: PadPlan;
  /** Apagaron a mano el pad que va solo: no vuelve hasta la próxima vez. */
  #refused = false;
  /** Parte sin final con pad en la que se está, y si la canción ya está por terminar. */
  #padPart = -1;
  #closing = false;
  /** Se la está escuchando para ver cómo queda, y no tocando. */
  #trial = false;
  /** Sonaba la última vez que se miró, y qué se pidió para que deje de sonar. */
  #moving = false;
  #halt: "here" | "end" | null = null;
  /** Está en escena: se la ve, y maneja el pad. */
  #onStage = false;
  /** Se dejó pedido que se vaya apagando. */
  #leaving = false;
  /** El código de tiempo que le toca decir, y si ya se dejó pedido que lo siga la próxima. */
  #code: Timecode | null = null;
  #yielding = false;
  /** Lo que se dejó pedido para cuando le toque, y cuándo cae su primer compás. */
  #planned: { entry: number; beats: number; at: number } | null = null;
  /** La última vez que se le pidió al motor empezar o parar. */
  #ordered = Number.NEGATIVE_INFINITY;
  #hope: Hope | null = null;

  /** La app puede anunciar las partes con su voz. */
  get speaks(): boolean {
    return this.#deck.speaks;
  }

  /** Sin pad es una que todavía espera su turno. */
  constructor(song: Song, deck: Deck, pad: Pad | null, mix: Mix, click = PLAIN, plan = NO_PAD) {
    this.song = song;
    this.#deck = deck;
    this.#pad = pad ?? nobody();
    this.#pad.sound = soundOf(plan);
    this.#onStage = pad !== null;
    this.#mix = mix;
    this.#click = click;
    this.#plan = plan;
    this.#mark();
    this.#count();
    this.#cast(mix);
    if (!mix.scenes) deck.followScenes(false);
    this.setMix(mix);
  }

  /** Se consulta en cada cuadro: así se entera de lo que cambia solo. */
  view(): View {
    const now = performance.now();
    if (this.#deck.context.state === "running") this.#awake = now;
    const status = this.#status();
    if (status.phase !== "stopped") this.over = null;
    else if (this.#moving && this.#halt !== "here" && !this.#trial) {
      this.over = this.#halt === "end" ? "asked" : "alone";
    }
    this.#moving = status.phase === "playing";
    // La banda volvió, sola con la parte que seguía o porque la subieron.
    if (this.#free && !status.lowered && now - this.#free.since > this.#answer) this.#endFree();
    const intent = {
      ...this.#intent,
      free: this.#free !== null,
      pad: this.#pad.note,
      asleep: now - this.#awake > NAP,
      unreadable: this.#deck.unreadable,
      counted: this.#entrance.beats,
    };
    this.shown = this.#source(status, intent, now);
    const view = look(this.song, this.shown.status, this.shown.heard, intent);
    if (intent.asleep && !this.#intent.asleep && status.phase !== "stopped") {
      // La banda siguió sola: cuando el sonido vuelva, que no vuelva la pista por cualquier lado.
      this.#halt = "here";
      this.#deck.stop(0, false);
      this.onAct?.(true);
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

  /** Si en ese lugar eligieron que el pad suene, o que no. */
  #wanted(section: number, bar: number): boolean | undefined {
    const { scene } = this.#section(section);
    // Si cambia más adelante, hasta ahí sigue como en la de antes.
    const now = bar < (scene?.from ?? 0) ? this.song.sections[section - 1]?.scene : scene;
    return this.#mix.scenes ? now?.pad : undefined;
  }

  /**
   * El pad que va solo: el que acompaña toda la canción, el de las partes que lo llevan y el que queda al
   * terminar. Lo que se hace a mano manda siempre.
   */
  #follow({ mode, ending, section, bar }: View, now: number) {
    const part = this.#section(section);
    const wanted = this.#wanted(section, bar);
    const going = (mode === "playing" || mode === "countIn") && !ending;
    const inside = mode === "playing" && going && (padded(part) || wanted === true);
    if (inside && section !== this.#padPart) this.#refused = false;
    this.#padPart = inside ? section : -1;
    const note = tonic(this.song.key);
    // Lo que se ve todavía puede ser de antes del último pedido.
    if (note === null || now - this.#ordered < this.#answer) return;
    // Ya se está yendo: qué se hace con el pad lo decide la que entra.
    if (this.#leaving && ending) return;

    const last = this.#section(this.song.sections.length - 1);
    const over = ending || (mode === "playing" && this.position() >= last.end);
    const closing = this.#plan.after && !this.#trial && over;
    const pad = this.#pad;
    if (inside || closing || (going && (wanted ?? this.#plan.along))) {
      if (pad.note === null && !this.#refused) {
        this.#play(note, closing ? FINISH_FADE : undefined);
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

  #source(status: Status, intent: Intent, now: number): Source {
    const { entry, beats, asked } = this.#entrance;
    const time = this.#deck.heardTime();
    const entered = status.phase === "playing" && !status.ending && status.entry === entry;
    if (status.phase !== "countIn" && !entered && now - asked < this.#answer) {
      // El motor todavía no empezó a contar. La pantalla no lo espera: ya se sabe por dónde se entra.
      const position = entry - beats * beatFrames(this.song, entry);
      const counts = beats > 0;
      const phase = counts ? "countIn" : "playing";
      const soon: Status = { ...status, phase, position, entry, ending: false };
      const heard = counts ? position - 1 : position;
      return { status: soon, heard, intent, still: true, time };
    }
    if (status.phase === "stopped") {
      return { status, heard: status.position, intent, still: true, time };
    }
    return { status, heard: this.#deck.heardPosition(time), intent, still: intent.asleep, time };
  }

  /** Con una reserva grande el motor trabaja de a tandas más largas, y tarda más en enterarse. */
  get #answer(): number {
    return ANSWER + (this.#deck.context.baseLatency || 0) * 1000;
  }

  /**
   * En qué anda, con lo último que se le pidió ya hecho. Si no, un segundo toque enseguida se entendería como
   * si el primero no hubiera existido.
   */
  #status(): Status {
    const status = this.#deck.status();
    const hope = this.#hope;
    if (hope && !hope.met(status) && performance.now() - hope.since < this.#answer) {
      return hope.as(status);
    }
    this.#hope = null;
    return status;
  }

  #expect(met: Hope["met"], as: Hope["as"]) {
    this.#hope = { since: performance.now(), met, as };
  }

  /** Con todo parado, elige por dónde se entra. En la cuenta, cambia por dónde se va a entrar. */
  #place(frame: number) {
    this.#deck.jump(frame, "now");
    this.#expect(
      ({ phase, entry }) => entry === frame || phase === "playing",
      (status) => {
        const position = status.position - status.entry + frame;
        return { ...status, position, entry: frame };
      },
    );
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

  /** La salida por la que suena. Las órdenes para un instante van con su reloj. */
  get context(): AudioContext {
    return this.#deck.context;
  }

  /** Ese instante ya salió por el parlante. */
  hears(at: number): boolean {
    return this.#deck.heardTime() >= at;
  }

  /** Veces que las pistas no llegaron a tiempo. */
  get dropouts(): number {
    return this.#deck.status().dropouts;
  }

  /** Suena algo de ella, aunque ya haya terminado y sea lo que queda en el aire. */
  get sounding(): boolean {
    return !this.#stopped();
  }

  /** Lo que le queda por sonar se acaba solo. */
  get fading(): boolean {
    return this.#leaving || this.#deck.status().ending || this.ends() !== null;
  }

  /**
   * Cuándo termina su última parte, y cuándo lo que queda sonando después. `null` si no va derecho al
   * final: da vueltas, va a saltar, o todavía falta una parte que no termina sola.
   */
  ends(): { end: number; silence: number } | null {
    const { phase, ending, position, pending, queued, looping } = this.#deck.status();
    const straight = phase === "playing" && !ending && !pending && queued === null;
    const ahead = this.song.sections.slice(sectionAt(this.song, position));
    const last = ahead.at(-1);
    if (!straight || looping !== null || this.#trial) return null;
    if (!last || ahead.some(({ endless }) => endless)) return null;
    return {
      end: this.#deck.timeOf(last.end),
      silence: this.#deck.timeOf(this.song.timeline.length),
    };
  }

  /** Cuándo empieza el próximo compás después de `since`, si hay un pulso que alguien esté siguiendo. */
  nextBar(since: number): number | null {
    const { phase, position, time } = this.#deck.status();
    const frame = position + (since - time) * this.song.timeline.sampleRate;
    const section = this.#section(sectionAt(this.song, frame));
    if (phase !== "playing" || section.endless === "pad" || frame >= section.end) return null;
    const bar = barAt(this.song, section, frame) + 1;
    return this.#deck.timeOf(bar < section.bars ? barStart(this.song, section, bar) : section.end);
  }

  /** Deja pedido irse apagando desde `at`. El golpe que caiga justo ahí ya es de la otra. */
  leave(at: number, fade: number) {
    const { band } = (this.#levels as Levels).master;
    const frames = Math.round(fade * this.song.timeline.sampleRate);
    this.#leaving = true;
    this.#deck.forget();
    this.#deck.schedule(at - JUST_BEFORE, { type: "master", band, guides: 0 });
    this.#deck.schedule(at, { type: "stop", fade: frames, rewind: true });
  }

  /** Al final se queda. */
  stay() {
    if (this.#yielding) {
      this.#yielding = false;
      this.#deck.forget();
      this.#deck.setTimecode(this.#code);
    }
    if (!this.#leaving) return;
    this.#leaving = false;
    this.#deck.forget();
    // Puede haber alcanzado a callarse el click.
    const { band, guides } = (this.#levels as Levels).master;
    this.#deck.setMaster(band, guides);
  }

  /** El código de tiempo que va diciendo. Con `null`, ninguno. */
  setCode(code: Timecode | null) {
    if (code === null && this.#code === null) return;
    this.#code = code;
    this.#deck.setTimecode(code);
  }

  /** La que sigue empieza en `at`: desde ahí lo dice ella. Los dos a la vez no los entendería nadie. */
  yieldCode(at: number) {
    if (!this.#code) return;
    this.#yielding = true;
    this.#deck.schedule(at, { type: "timecode", code: null });
  }

  /** Ya le toca a otra: lo que le quede por sonar, suena solo. */
  retire() {
    this.#pad = nobody();
    this.#onStage = false;
    this.beyond = null;
    this.onAct = null;
    this.setCode(null);
  }

  /** Ni siquiera lo que le quedaba. */
  silence() {
    this.#deck.stop(PAUSE_FADE, true);
  }

  /** Se van de la pantalla: se apaga todo, también el pad. Cortado de golpe haría ruido en los auriculares. */
  quit() {
    this.silence();
    this.#hush(PAUSE_FADE);
  }

  /**
   * La deja parada justo donde empieza. Dice si ya puede entrar en el acto: para la que sigue en un
   * repertorio, mientras todavía suena la de antes.
   */
  poised(): boolean {
    const { phase, position, ready } = this.#deck.status();
    if (phase !== "stopped") return false;
    const entry = this.#way(0);
    if (position !== entry) this.#deck.jump(entry, "now");
    return position === entry && ready;
  }

  /** La deja parada en ese compás, sin que suene. Dice si ya puede entrar por ahí en el acto. */
  cue(frame: number): boolean {
    const { phase, position, ready } = this.#deck.status();
    if (phase !== "stopped") return false;
    if (position !== frame) this.#deck.jump(frame, "now");
    return position === frame && ready;
  }

  /**
   * Entra sin contar por donde se la dejó con `cue`, y ese compás se oye dentro de `wait` segundos. Sigue en lo
   * que andaba el equipo al que releva: si daba vueltas, si iba a saltar, o si la banda estaba baja.
   */
  join(frame: number, wait: number, from: Status) {
    const deck = this.#deck;
    const { sampleRate, sections } = this.song.timeline;
    const early = sections.find(({ start }) => Math.round(start) === frame)?.early ?? 0;
    // Lo que se deja pedido es para cuando sale del motor, y se oye un poco después.
    const at = deck.heardTime() + wait - deck.runUp - early / sampleRate;
    deck.forget();
    deck.schedule(at, { type: "enter", target: frame, countIn: 0, keep: false });
    const { looping, pending, lowered } = from;
    if (lowered) deck.schedule(at, { type: "band", lowered, fade: 0 });
    if (looping !== null) deck.schedule(at, { type: "loop", section: looping });
    if (pending && !pending.looped) {
      const { target, lead } = pending;
      const { end } = this.#section(sectionAt(this.song, frame));
      const soon = lead !== null && frame + lead < end - 1;
      deck.schedule(at, { type: "jump", target, when: soon ? "bar" : "sectionEnd" });
    }
    this.#begin(frame, 0, wait);
  }

  /** Con cuántos golpes empieza. Con `lost` nadie viene siguiendo un pulso, y se cuenta sí o sí. */
  opening(lost: boolean): number {
    return this.#countIn(this.#way(0), this.#section(0), lost);
  }

  /** Cuánto dura un compás por donde empieza, en golpes y en segundos. */
  get bar() {
    const { beatsPerBar, timeline } = this.song;
    const seconds = (beatsPerBar * beatFrames(this.song, this.#way(0))) / timeline.sampleRate;
    return { beats: beatsPerBar, seconds };
  }

  /** Segundos entre que se le pide empezar y su primer compás. */
  lead(beats: number): number {
    if (beats > 0) return (beats / this.bar.beats) * this.bar.seconds;
    const { sampleRate, sections } = this.song.timeline;
    return this.#deck.runUp + (sections[0]?.early ?? 0) / sampleRate;
  }

  /** Deja pedido que empiece en `at`, en segundos de su reloj. Lo que se le haya pedido antes no va más. */
  schedule(at: number, beats: number) {
    const entry = this.#way(0);
    const lead = this.lead(beats);
    this.#planned = { entry, beats, at: at + lead };
    this.#deck.forget();
    this.#deck.schedule(at, { type: "enter", target: entry, countIn: beats, keep: false });
    const { gain, route } = (this.#levels as Levels).click;
    // Lo que se adelanta suena sobre el final de la otra, y los golpes que manda son los de ella.
    const hushed = beats === 0 && lead > 2 * JUST_BEFORE;
    if (hushed) this.#deck.setClick(0, route);
    if (hushed) this.#deck.schedule(at + lead - JUST_BEFORE, { type: "click", gain, route });
  }

  /** Se arrepintieron: no empieza, y si justo estaba empezando se calla. */
  unschedule() {
    if (!this.#planned) return;
    this.#planned = null;
    this.#deck.forget();
    this.#deck.stop(PAUSE_FADE, true);
    const { gain, route } = (this.#levels as Levels).click;
    this.#deck.setClick(gain, route);
  }

  /**
   * Le toca. Desde ahora el pad es suyo, y sigue como venía; si se le había pedido empezar, ya empezó. Con
   * `alone` cambió sola: el toque que venía en camino era para la otra.
   */
  take(pad: Pad, alone = false) {
    const now = performance.now();
    this.#pad = pad;
    // El que viene sonando de la otra sigue como está: cambia recién al empezar esta.
    pad.sound = soundOf(this.#plan);
    this.#onStage = true;
    this.#awake = now;
    if (alone) this.#seen = { section: 0, since: now, playing: now };
    const { pad: level } = levels(this.#mix, this.song.stems.length, pad.loud);
    pad.setLevel(level.gain, level.route);
    this.#levels = { ...(this.#levels as Levels), pad: level };
    const planned = this.#planned;
    this.#planned = null;
    if (!planned) return;
    const { currentTime } = this.#deck.context;
    this.#begin(planned.entry, planned.beats, Math.max(0, planned.at - currentTime));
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
    this.#halt = null;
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
    if (this.#stopped()) this.#place(this.#way(0));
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
    if (mode !== "playing") return this.#place(way);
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
      const double = performance.now() - this.#asked < DOUBLE_TAP;
      if (double) return;
      this.#asked = performance.now();
      const endless = this.#section(section).endless !== undefined;
      if (this.beyond?.(endless)) return;
      // Si la última no tiene final, y no hay otra canción, para adelante es terminar.
      if (endless) this.finish();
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
    else this.#place(this.#way(section + by));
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
    this.onAct?.(false);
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
      this.#play(note, BAND_DOWN);
    }
    this.onAct?.(false);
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
      this.#play(note);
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
    this.#play(note);
  }

  #play(...how: Parameters<Pad["play"]>) {
    this.#pad.play(...how);
    this.#pad.key = this.song.key;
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
    const { along, after } = this.#plan;
    this.#plan = plan;
    if (along !== plan.along || after !== plan.after) this.#refused = false;
    this.#pad.sound = soundOf(plan);
    this.#pad.renew();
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
    this.#halt = null;
    this.#deck.keepGoing();
    this.#expect(
      ({ phase, ending }) => phase !== "playing" || !ending,
      (status) => ({ ...status, ending: false }),
    );
  }

  /** No espera a que se apague solo. */
  stopNow() {
    this.#stop(PAUSE_FADE, true);
  }

  /** Cómo suena el click. Con todo parado se lo hace oír, para saber si quedó como se quería. */
  setClick(click: Click) {
    const before = this.#click;
    this.#click = click;
    if (before.spoken !== click.spoken || swells(before) !== swells(click)) this.#count();
    if (sameMarking(before, click)) return;
    this.#mark();
    this.hearClick();
  }

  /** Un compás de click, para oír cómo quedó. Sonando no hace falta: ya se lo está oyendo. */
  hearClick() {
    if (!this.#onStage) return;
    const { mode } = this.view();
    if (mode === "waiting" || mode === "paused") this.#deck.tryClick();
  }

  #mark() {
    const { sound, accent, every, split } = this.#click;
    this.#deck.setMarking({ sound, accent, every, split });
  }

  /** Cómo se entra: con la voz contando o no, y con la banda debajo o no. */
  #count() {
    this.#deck.setCounting(this.#click.spoken);
    this.#deck.setSwell(swells(this.#click));
  }

  /** Qué pistas no se van con la banda. Ahí está la original, y la voz que anuncia las partes. */
  #cast({ voice, tracks }: Mix) {
    const originals = tracks.flatMap(({ original, stems }) => (original ? stems : []));
    for (const [index, { kind }] of this.song.stems.entries()) {
      if (kind === "guide" && voice === "song") this.#deck.setRole(index, "cues");
      else if (isGuide(kind) || originals.includes(index)) this.#deck.setRole(index, "guide");
    }
  }

  /** Le pasa al motor solo lo que cambió. */
  setMix(mix: Mix) {
    if (mix.voice !== this.#mix.voice) this.#cast(mix);
    if (mix.scenes !== this.#mix.scenes) this.#deck.followScenes(mix.scenes);
    this.#mix = mix;
    const next = levels(mix, this.song.stems.length, this.#pad.loud);
    const last = this.#levels;
    const moved = (before: Output | undefined, now: Output) =>
      before?.gain !== now.gain || !sameRoute(before.route, now.route);
    const { band, guides } = next.master;
    if (last?.master.band !== band || last.master.guides !== guides) {
      this.#deck.setMaster(band, guides);
    }
    if (moved(last?.click, next.click)) this.#deck.setClick(next.click.gain, next.click.route);
    if (moved(last?.voice, next.voice)) this.#deck.setVoice(next.voice.gain, next.voice.route);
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
    // La de la app también habla cuando la de la canción se equivocaría.
    const own = id === "guide" ? this.#deck.voiceLevel(side) : 0;
    return stems.reduce((most, stem) => Math.max(most, this.#deck.stemLevel(stem, side)), own);
  }

  /** Lo mismo para la salida. El pad va por su cuenta. */
  outputLevel(side: 0 | 1): number {
    return Math.max(this.#deck.outputLevel(side), this.#padLevel(side));
  }

  #padLevel(side: 0 | 1): number {
    const { left, right } = (this.#levels as Levels).pad.route;
    return left % 2 === side || right % 2 === side ? this.#pad.level() : 0;
  }

  #section(index: number): Section {
    return this.song.sections[index] as Section;
  }

  /** Por dónde se entra a una parte. A una sin final, después de lo que queda sonando de la de antes. */
  #way(index: number): number {
    return this.song.timeline.sections[index]?.again ?? this.#section(index).start;
  }

  #stopped(): boolean {
    return this.#status().phase === "stopped";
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
    if (this.#pad.loud === loud) return;
    this.#pad.loud = loud;
    this.setMix(this.#mix);
  }

  #stop(fade: number, rewind: boolean) {
    this.#ordered = performance.now();
    this.#halt = rewind ? "end" : "here";
    this.#intent = { ...this.#intent, pausing: false };
    this.#entrance.asked = Number.NEGATIVE_INFINITY;
    this.#deck.stop(fade, rewind);
    // Sonando se va de a poco. En la cuenta se calla ahí mismo.
    this.#expect(
      ({ phase, ending }) => phase === "stopped" || ending,
      (status) =>
        status.phase === "playing"
          ? { ...status, ending: true }
          : { ...status, phase: "stopped", position: rewind ? 0 : status.entry },
    );
    this.onAct?.(true);
  }

  /** Con `keep` vuelve todo como estaba antes de la pausa. */
  #enter(entry: number, keep = false) {
    const into = this.#section(sectionAt(this.song, entry));
    const lost = this.#intent.rescued || this.#section(this.#seen.section).endless === "pad";
    const beats = this.#countIn(entry, into, lost);
    this.onAct?.(false);
    this.#hope = null;
    this.#deck.enter(entry, beats, keep);
    const counted = (beats * beatFrames(this.song, entry)) / this.song.timeline.sampleRate;
    this.#begin(entry, beats, counted, keep);
  }

  /** El motor ya tiene la orden de entrar: lo que hay que ver, y qué hace el pad en los segundos que faltan. */
  #begin(entry: number, beats: number, counted: number, keep = false) {
    this.#intent = { ...this.#intent, soon: keep && this.#intent.soon, rescued: false };
    this.#ordered = performance.now();
    this.#entrance = { entry, beats, asked: this.#ordered };
    this.#trial = false;
    this.#halt = null;
    this.#refused &&= keep;
    const pad = this.#pad;
    if (pad.note === null || (keep && this.#free)) return;
    const own = tonic(this.song.key);
    // El que quedó sonando de la canción anterior pasa al tono de esta. El que eligieron acá, no se toca.
    const strange = pad.key !== this.song.key && pad.note !== own;
    if (pad.held) {
      if (strange && own !== null) this.#play(own);
      else pad.renew();
      return;
    }
    // Si donde se entra también va el pad, es el mismo: no se corta para empezar de nuevo.
    const section = sectionAt(this.song, entry);
    const into = this.#section(section);
    const wanted = this.#wanted(section, barAt(this.song, into, entry));
    if (padded(into) || (wanted ?? this.#plan.along)) {
      if (strange && own !== null) this.#play(own);
      else pad.renew();
      pad.auto = true;
      return;
    }
    // Sin cuenta, o sin saber el tono, no hay cómo acompañar: que no choque con la banda.
    if (strange && (own === null || beats === 0)) return pad.stop(SWIFT);
    // Acompaña la cuenta y se va cuando ya entró la banda.
    if (strange) this.#play(own as number);
    pad.stop(PAD_FADE, counted);
  }

  /**
   * Con cuántos golpes se entra por ahí. Después de un rescate, o de una parte sin click, nadie sabe dónde
   * cae el compás (`lost`): se cuenta siempre, es la única manera de que vuelvan todos juntos.
   */
  #countIn(entry: number, into: Section, lost: boolean): number {
    // En una sin final no hay banda que tenga que entrar junta.
    if (into.endless) return 0;
    const { beatsPerBar } = this.song;
    const bars = Math.max(this.#click.count, lost ? 1 : 0);
    // Si la parte se adelanta un compás entero, con uno solo de cuenta no habría desde dónde seguirla.
    const early = into.start === entry ? into.early : 0;
    return beatsPerBar * (bars > 0 && early >= beatsPerBar ? Math.max(2, bars) : bars);
  }

  #jump(section: number, soon: boolean) {
    this.onAct?.(false);
    this.#asked = performance.now();
    this.#intent = { ...this.#intent, soon };
    // A la que sigue se llega como está escrito, con el final de esta sonando un compás más.
    const flows = section === this.#seen.section + 1 && !this.#free;
    const target = flows ? this.#section(section).start : this.#way(section);
    this.#deck.jump(target, soon ? "bar" : "sectionEnd");
    this.#expect(
      ({ phase, pending, queued, entry }) =>
        phase !== "playing" || [pending?.target, queued, entry].includes(target),
      (status) => ({ ...status, queued: target, pending: null }),
    );
  }
}
