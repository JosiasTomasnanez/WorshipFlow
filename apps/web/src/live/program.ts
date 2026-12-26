import type { Section, Song } from "../song/demo";
import type { Pass } from "../song/setlist";
import { savedClick } from "./click";
import { CutWatch } from "./cuts";
import type { View } from "./look";
import { savedMix } from "./mix";
import { type Knobs, type LoadDeck, Opened } from "./opened";
import { savedPadPlan } from "./pad-plan";
import { across, Sound } from "./sound";
import type { Stage } from "./stage";

/** Una canción de la lista, como va a sonar. */
export interface Act {
  song: Song;
  load: LoadDeck;
  /** Cómo se pasa a la que venga después. */
  pass: Pass;
  /** A qué hora empieza, en el código de tiempo. */
  hour?: number | undefined;
}

type Rates = readonly [number, ...number[]];

/** Lo que está en escena, que puede ser una prueba de cómo quedaría en otro orden. */
interface Part extends Pick<Act, "song" | "load"> {
  knobs(): Knobs;
}

/** Cuándo y cómo arranca la que sigue, en segundos del reloj de la que suena. */
interface Cue {
  at: number;
  /** Los golpes que cuenta. */
  beats: number;
  /** Desde cuándo se va apagando la que suena. Sin esto, termina como se grabó. */
  leave?: { at: number; fade: number };
}

/** Con cuánto adelanto se deja pedido. Con otra app adelante, el navegador deja mirar cada un segundo. */
const HORIZON = 4;
/** Más cerca que esto ya no se la retoca, en segundos: puede estar empezando. */
const CLOSE = 0.3;
/** Lo que se le da al motor para enterarse de un pedido, además de la tanda que ya está calculando. */
const SOON = 0.15;
/** Una diferencia más chica que esta no se oye, y no vale la pena corregirla. */
const SLACK = 0.004;
/** Lo menos que tarda en irse la banda si pasan antes de que termine. */
const LEAVING = 2;
/** Y si lo que sigue es un pad, que no tiene cuenta para acompañar. */
const INTO_PAD = 4;
/** Milisegundos que tarda en verse en el motor lo que se acaba de pedir. */
const ANSWER = 400;
/** Si la que sigue termina de abrirse después de este rato, ya no arranca sola. */
const PATIENCE = 6000;

const saved = (song: Song, hour?: number): Knobs => ({
  hour,
  mix: savedMix(song),
  click: savedClick(song),
  padPlan: savedPadPlan(song),
});

/**
 * Lo que se toca de corrido: una canción suelta, o un repertorio. Es el dueño del sonido. Mientras suena una
 * deja lista la que sigue, y pasa de una a otra sin que se corte nada.
 */
export class Program {
  #acts: readonly (Act | null)[] = [];
  #at = 0;
  #turns = 0;
  #part: Part | null = null;
  #sound: Sound | null = null;
  #now: Opened | null = null;
  /** La que sigue, ya abierta o abriéndose. */
  #next: { index: number; opened: Opened } | null = null;
  /** Las que ya pasaron y todavía se oyen. */
  #ringing: Opened[] = [];
  /** La que eligieron a mano para después, si no es la que toca. */
  #picked: number | null = null;
  /** Cómo se pasa esta vez, si no es como dice la lista. */
  #pass: Pass | null = null;
  /** Lo que se dejó pedido, y si fue con «Pasar ahora». */
  #cue: (Cue & { byHand: boolean }) | null = null;
  /** Pidieron pasar ahora, y todavía no se pudo. */
  #hurried = false;
  /** Hasta cuándo no se deja pedido nada: recién tocaron algo de la que suena. */
  #held = 0;
  /** Hasta cuándo arranca sola en cuanto esté lista. */
  #eager = 0;
  /** Desde que se prendió el sonido, ya hubo alguna lista para tocar. */
  #running = false;
  /** Terminó la última. */
  #done = false;
  readonly cuts = new CutWatch();
  readonly #listeners = new Set<() => void>();
  #version = 0;
  readonly #start: (rates: Rates) => Sound;

  constructor(start = (rates: Rates) => new Sound(rates)) {
    this.#start = start;
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
  /** Cambia cada vez que hay algo nuevo para mostrar. */
  readonly version = () => this.#version;

  #tell() {
    this.#version++;
    for (const listener of this.#listeners) listener();
  }

  /** Cuál de la lista está en escena. */
  get at(): number {
    return this.#at;
  }

  /** Cuántas veces se cambió de canción: la misma puede volver. */
  get turns(): number {
    return this.#turns;
  }

  /** La que sigue, si hay otra que se pueda tocar. */
  get next(): number | null {
    if (this.#picked !== null) return this.#picked;
    const after = this.#acts.findIndex((act, index) => index > this.#at && act);
    return after < 0 ? null : after;
  }

  get previous(): number | null {
    const before = this.#acts.findLastIndex((act, index) => index < this.#at && act);
    return before < 0 ? null : before;
  }

  /** Cómo se va a pasar a la que sigue. */
  get pass(): Pass {
    return this.#pass ?? this.#acts[this.#at]?.pass ?? "wait";
  }

  /** Por qué no se pudo dejar lista la que sigue. */
  get trouble(): string | null {
    return this.#next?.opened.problem ?? null;
  }

  /** Se pidió pasar ahora, y todavía no se oye. */
  get hurrying(): boolean {
    return this.#hurried || this.#cue?.byHand === true;
  }

  /** El sonido está prendido, aunque la canción todavía se esté abriendo. */
  get on(): boolean {
    return this.#sound !== null;
  }

  /** Ya se estuvo tocando: si falta cargar esta, es porque se pasó a ella. */
  get running(): boolean {
    return this.#running;
  }

  /** Hay música andando: elegir otra es para después, y no enseguida. */
  get sounding(): boolean {
    return this.#now?.stage?.sounding === true;
  }

  /** Ya se tocó todo, hasta la última. */
  get done(): boolean {
    return this.#done;
  }

  /** Lo que se sabe de esa canción, si es la que está en escena. */
  opened(song: Song): Opened | null {
    return this.#now?.song === song ? this.#now : null;
  }

  /** Lo que hay para tocar. Lo que no está en este equipo va como `null`, y se lo saltea. */
  setList(acts: readonly (Act | null)[], at = this.#at) {
    this.#acts = acts;
    this.#at = at;
    if (this.#next && acts[this.#next.index]?.song !== this.#next.opened.song) this.#drop();
    // La que piden en el momento puede necesitar otra salida, y Safari las deja abrir solo desde un toque.
    for (const act of acts) if (act) this.#sound?.output(act.song.timeline.sampleRate);
    this.#tell();
  }

  /** Lo que muestra la pantalla. Si es otra versión de la misma canción, se la abre de nuevo. */
  perform(song: Song, load: LoadDeck, knobs: () => Knobs) {
    const same = this.#part?.song === song && this.#part.load === load;
    this.#part = { song, load, knobs };
    if (same || !this.#sound) return;
    this.#uncue();
    this.#now?.close();
    this.#now = this.#open(this.#sound, this.#part);
    this.#tell();
  }

  /** Tiene que salir de un toque: si no, el navegador no lo deja sonar. */
  open() {
    if (!this.#part || (this.#sound && !this.#now?.problem)) return;
    this.#restart(this.#part);
  }

  /** Prende el sonido de nuevo, con lo que se haya cambiado. También tiene que salir de un toque. */
  reopen() {
    if (this.#part && this.#sound && !this.sounding) this.#restart(this.#part);
  }

  #restart(part: Part) {
    const before = this.#sound?.pad;
    const running = this.#running;
    // Lo que falló puede ser la salida de audio: se empieza de cero.
    this.#shut();
    this.#running = running;
    const { song } = part;
    const others = this.#acts.flatMap((act) => act?.song.timeline.sampleRate ?? []);
    this.#sound = this.#start([song.timeline.sampleRate, ...others]);
    // Si había quedado el pad, es lo único que suena: que no se vaya.
    if (before) this.#sound.pad.follow(before);
    this.cuts.renew();
    this.#now = this.#open(this.#sound, part);
    this.#tell();
  }

  close() {
    this.#shut();
    this.#part = null;
  }

  #shut() {
    this.#drop();
    for (const opened of [this.#now, ...this.#ringing]) opened?.close();
    this.#now = null;
    this.#ringing = [];
    this.#sound?.close();
    this.#sound = null;
    this.#running = false;
    this.#eager = 0;
  }

  /** Vuelve a sonar si el sistema había pausado el audio. */
  wake() {
    this.#sound?.wake();
  }

  /** Movieron algo que vale para todas, como el click: la que sigue ya está abierta y lo tiene que saber. */
  refresh() {
    const stage = this.#next?.opened.stage;
    if (!stage) return;
    const { mix, click } = saved(stage.song);
    stage.setMix(mix);
    stage.setClick(click);
  }

  /** Al terminar, la que sigue arranca sola. O queda lista, y espera a que la toquen. */
  link(on: boolean) {
    if (this.#begun) return;
    const usual = this.#acts[this.#at]?.pass ?? "wait";
    this.#pass = on ? (usual === "wait" ? "go" : usual) : "wait";
    if (!on) this.#uncue();
    this.#tell();
  }

  /** Si la otra ya está empezando, la que está en escena es ella. */
  settle() {
    if (this.#begun) this.#turn((this.#next as { index: number }).index, true);
  }

  /** Eligieron otra. Con todo parado se pasa a ella; si hay algo sonando, queda como la que sigue. */
  pick(index: number) {
    this.settle();
    if (!this.#acts[index] || index === this.#at) return;
    if (!this.sounding) return this.#turn(index);
    this.#picked = null;
    if (this.next !== index) this.#picked = index;
    if (this.#next?.index !== index) this.#drop();
    this.#tell();
  }

  /** Pasa ya, sin esperar a que termine: la que suena se va apagando mientras cuenta la otra. */
  passNow() {
    const { next } = this;
    const stage = this.#now?.stage;
    if (next === null || this.hurrying || this.#begun) return;
    if (!stage?.sounding) return this.#turn(next);
    if (this.#twice(next)) {
      stage.stopNow();
      this.#eager = performance.now() + PATIENCE;
      return;
    }
    this.#hurried = true;
    this.tick();
    this.#tell();
  }

  /** Se arrepintieron de pasar: la que suena sigue como venía. */
  cancel() {
    if (this.#begun) return;
    this.#hurried = false;
    this.#uncue();
    this.#tell();
  }

  /** Va a esa. Si hay algo sonando, sin esperar a que termine. */
  goTo(index: number) {
    const { sounding } = this;
    this.pick(index);
    if (sounding && this.next === index) this.passNow();
  }

  /** La otra ya está empezando, aunque todavía no se haya oído: es tarde para arrepentirse. */
  get #begun(): boolean {
    const now = this.#now?.stage?.context.currentTime ?? 0;
    return this.#cue !== null && this.#cue.at <= now;
  }

  /** Es la misma que está en escena. Sus archivos no se pueden leer en dos lugares a la vez. */
  #twice(index: number): boolean {
    const song = this.#acts[index]?.song;
    return song?.id === this.#now?.song.id && song?.stems.length !== 0;
  }

  /** Se llama en cada cuadro de pantalla y, con otra app adelante, cada tanto. */
  tick() {
    this.#sweep();
    const now = this.#now;
    const stage = now?.stage;
    this.cuts.look(stage?.sounding ? stage : null);
    if (!now || !stage) return;
    const view = stage.view();
    now.view = view;
    if (this.#ringing.length === 0) this.#prepare(this.#sound as Sound);
    const { over } = stage;
    stage.over = null;
    const { next } = this;
    if (next === null) return this.#finish(over !== null || (this.#done && !stage.sounding));
    // La que sigue dejó de funcionar: se la abre de nuevo cuando le toque.
    if (this.#cue && !this.#next?.opened.stage) this.#uncue();
    if (this.#cue && (over || stage.hears(this.#cue.at))) return this.#turn(next, true);
    if (over) {
      // Venía enganchada, y no llegó a estar lista: arranca en cuanto pueda.
      if (over === "alone" && this.pass !== "wait") this.#eager = performance.now() + PATIENCE;
      return this.#turn(next, true);
    }
    if (this.#hurried) this.#hurry(stage, view);
    else this.#plan(stage);
  }

  /** No queda otra: si esta termina, terminó todo. A menos que la vuelvan a tocar. */
  #finish(done: boolean) {
    if (done === this.#done) return;
    this.#done = done;
    this.#tell();
  }

  /** Suelta las que ya no se oyen: la que sigue necesita ese lugar. */
  #sweep() {
    if (this.#ringing.length === 0) return;
    this.#ringing = this.#ringing.filter((opened) => {
      const { stage } = opened;
      if (!stage?.sounding) {
        opened.close();
        return false;
      }
      // Justo al pasar le pidieron otra cosa, y así no terminaría nunca.
      if (!stage.fading) stage.silence();
      return true;
    });
  }

  #prepare(sound: Sound) {
    const { next } = this;
    const act = next === null ? null : this.#acts[next];
    // La misma dos veces seguidas se abre recién cuando esta termine.
    if (this.#next || next === null || !act || this.#twice(next)) return;
    const { song, load, hour } = act;
    const part = { song, load, knobs: () => saved(song, hour) };
    this.#next = { index: next, opened: this.#open(sound, part, true) };
  }

  #drop() {
    this.#uncue();
    this.#next?.opened.close();
    this.#next = null;
  }

  #open(sound: Sound, part: Part, aside = false): Opened {
    return new Opened({
      ...{ ...part, aside },
      context: sound.output(part.song.timeline.sampleRate),
      onChange: (opened) => {
        const here = opened === this.#now;
        if (here && opened.stage) this.#lead(sound, opened, opened.stage);
        // Cuánto le falta a la que sigue no se muestra: volver a dibujar mientras suena la otra es al vicio.
        if (here || !opened.loading) this.#tell();
      },
    });
  }

  /** La pone en escena: el pad es de ella, y sus botones pueden pasar a la que sigue. */
  #lead(sound: Sound, now: Opened, stage: Stage, alone = false) {
    this.#running = true;
    stage.take(sound.pad, alone);
    stage.beyond = (endless) => {
      if (this.next === null) return false;
      if (endless) this.passNow();
      else this.link(true);
      return true;
    };
    stage.onAct = (stops) => {
      this.#hurried = false;
      this.#held = performance.now() + ANSWER;
      if (!this.#begun) this.#uncue();
      // Lo que quedaba en el aire de la anterior tampoco sigue.
      if (stops) for (const { stage: before } of this.#ringing) before?.silence();
    };
    const eager = performance.now() < this.#eager;
    this.#eager = 0;
    if (eager) stage.start();
    now.view = stage.view();
  }

  /** Pasa a otra de la lista. Con `alone` cambió sola. */
  #turn(to: number, alone = false) {
    const { song, load, hour } = this.#acts[to] as Act;
    const before = this.#now;
    const prepared = this.#next?.index === to ? this.#next.opened : null;
    if (prepared) this.#next = null;
    else this.#drop();
    this.#at = to;
    this.#turns++;
    this.#picked = null;
    this.#pass = null;
    this.#cue = null;
    this.#hurried = false;
    this.#done = false;
    this.#held = 0;
    this.#part = { song, load, knobs: () => saved(song, hour) };
    const sound = this.#sound;
    // La misma otra vez ya está abierta, y parada en el principio.
    if (sound && (before?.song !== song || !before.stage)) {
      before?.stage?.retire();
      if (before?.stage?.sounding) this.#ringing.push(before);
      else before?.close();
      // Lo que falló al prepararla puede haber sido por falta de lugar: ahora hay.
      if (prepared?.problem) prepared.close();
      const ready = prepared && !prepared.problem;
      this.#now = ready ? prepared : this.#open(sound, this.#part);
    }
    if (sound && this.#now?.stage) this.#lead(sound, this.#now, this.#now.stage, alone);
    this.#tell();
  }

  /** Lo que se había dejado pedido no va más. */
  #uncue() {
    if (!this.#cue) return;
    this.#cue = null;
    this.#next?.opened.stage?.unschedule();
    this.#now?.stage?.stay();
  }

  #launch(stage: Stage, next: Stage, cue: Cue, byHand = false) {
    next.schedule(across(cue.at, stage.context, next.context), cue.beats);
    if (cue.leave) stage.leave(cue.leave.at, cue.leave.fade);
    else stage.stay();
    stage.yieldCode(cue.at);
    this.#cue = { ...cue, byHand };
  }

  /** Deja pedido que la que sigue arranque justo cuando le toca. Si algo cambió, lo corrige. */
  #plan(stage: Stage) {
    const next = this.#next?.opened.stage;
    if (!next || this.#cue?.byHand || performance.now() < this.#held) return;
    const now = stage.context.currentTime;
    const { baseLatency } = stage.context;
    if (this.#cue && this.#cue.at - now < CLOSE + baseLatency) return;
    const due = this.#due(stage, next, now + SOON + baseLatency);
    if (!due || due.at - now > HORIZON) return this.#uncue();
    if (!this.#cue && !next.poised()) return;
    if (this.#cue && Math.abs(this.#cue.at - due.at) < SLACK) return;
    this.#launch(stage, next, due);
  }

  /**
   * Cuándo tiene que arrancar sola, si es que arranca sola y la que suena va derecho al final. No puede ser
   * antes de `soon`: si ya pasó su momento, arranca apenas se pueda.
   */
  #due(stage: Stage, next: Stage, soon: number): Cue | null {
    const ends = this.pass === "wait" ? null : stage.ends();
    if (!ends) return null;
    const { end, silence } = ends;
    const endless = next.song.sections[0]?.endless;
    const joined = end - next.lead(0);
    if (this.pass === "blend" && (!endless || endless === "pad")) {
      const beats = endless ? 0 : Math.max(next.opening(false), next.song.beatsPerBar);
      const fade = endless ? INTO_PAD : next.lead(beats);
      const at = Math.max(soon, end - fade);
      return { at, beats, leave: { at, fade } };
    }
    // Un pad o un click, que no tienen banda, entran siempre con el compás.
    if (endless) return { at: Math.max(soon, joined), beats: 0 };
    if (this.pass === "join" && joined >= soon) return { at: joined, beats: 0 };
    // Se cuenta sobre lo último que queda en el aire. Si ya no llega a entrar pegada, también.
    const beats = next.opening(false);
    return { at: Math.max(soon, end, silence - next.lead(beats)), beats };
  }

  /** Pidieron pasar ya: en el próximo compás, si hay un pulso, y contando para entrar todos juntos. */
  #hurry(stage: Stage, { mode, section }: View) {
    const next = this.#next?.opened.stage;
    if (this.trouble) {
      this.#hurried = false;
      return this.#tell();
    }
    if (!next?.poised()) return;
    this.#hurried = false;
    const { currentTime, baseLatency } = stage.context;
    const soon = currentTime + SOON + baseLatency;
    const { endless } = stage.song.sections[section] as Section;
    const beats = next.opening(endless === "pad");
    const lead = next.lead(beats);
    // Sin cuenta, lo que cae en el compás es la entrada.
    const ahead = beats > 0 ? 0 : lead;
    const bar = stage.nextBar(soon + ahead) ?? soon + ahead;
    const at = bar - ahead;
    // De la banda queda algo mientras la otra cuenta. Un click, o una cuenta, no se mezcla con otra.
    const banded = mode === "playing" && !endless;
    const leave = banded ? { at, fade: Math.max(lead, LEAVING) } : { at: bar, fade: 0 };
    this.#launch(stage, next, { at, beats, leave }, true);
    this.#tell();
  }
}
