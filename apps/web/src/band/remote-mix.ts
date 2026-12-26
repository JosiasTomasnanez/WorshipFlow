import type { Meters } from "../live/meters";
import type { Mix } from "../live/mix";
import { joined, type Shift, shifted, shiftOf } from "./shift";
import type { Down, Up } from "./wire";

/** Cada cuánto se manda lo que se va moviendo, en milisegundos. Entre uno y otro se junta. */
const EVERY = 50;
/** Cada cuánto se repite que la mezcla está a la vista. */
const REPEAT = 800;

type Shifting = Extract<Up, { type: "shift" }>;
/** Contesta si salió: sin conexión no se manda nada. */
type Say = (up: Omit<Shifting, "at"> | { type: "mixing" }) => boolean;

/**
 * La mezcla del equipo que dirige, vista desde otro. La perilla se mueve en el momento, sin esperar al wifi: a lo
 * último que contó el otro equipo se le suma lo que se movió acá y todavía no contestó.
 */
export class RemoteMix implements Meters {
  readonly #say: Say;
  readonly #changed: () => void;
  #told: { song: number; mix: Mix } | null = null;
  #levels: readonly number[] = [];
  /** Lo que se mandó y todavía no contestó. */
  #flying: { number: number; shift: Shift }[] = [];
  /** Lo que sale en el próximo mensaje. */
  #waiting: Shift | null = null;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #watching: ReturnType<typeof setInterval> | undefined;
  #count = 0;
  #shown: Mix | null = null;

  constructor(say: Say, changed: () => void) {
    this.#say = say;
    this.#changed = changed;
  }

  /** Se abre o se deja de mirar. Solo a quien la mira se la mandan. */
  watch(on: boolean) {
    clearInterval(this.#watching);
    this.#watching = undefined;
    if (!on) return this.forget();
    this.#say({ type: "mixing" });
    this.#watching = setInterval(() => this.#say({ type: "mixing" }), REPEAT);
  }

  /** Lo que se movió y no se sabe si llegó ya no cuenta: al volver se ve cómo quedó de verdad. */
  drop() {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#flying = [];
    this.#waiting = null;
    this.#update();
  }

  forget() {
    this.#told = null;
    this.#levels = [];
    this.drop();
  }

  /** Recién se entró: si está a la vista, que la manden ya. */
  joined() {
    this.drop();
    if (this.#watching !== undefined) this.#say({ type: "mixing" });
  }

  learn(news: Extract<Down, { type: "mix" | "levels" }>) {
    if (this.#watching === undefined) return;
    if (news.type === "levels") {
      this.#levels = news.levels;
      return;
    }
    if (news.song !== this.#told?.song) this.drop();
    this.#told = news;
    this.#flying = this.#flying.filter(({ number }) => number > news.got);
    this.#update();
  }

  /** Cómo está la de esa canción. `null` hasta que la manden. */
  of(song: number | null | undefined): Mix | null {
    return this.#told?.song === song ? this.#shown : null;
  }

  set(next: Mix) {
    const shift = this.#shown && shiftOf(this.#shown, next);
    if (!shift) return;
    this.#waiting = this.#waiting ? joined(this.#waiting, shift) : shift;
    this.#update();
    if (this.#timer === undefined) this.#send();
  }

  #send() {
    this.#timer = undefined;
    const [shift, song] = [this.#waiting, this.#told?.song];
    if (!shift || song === undefined) return;
    this.#waiting = null;
    const number = ++this.#count;
    this.#flying.push({ number, shift });
    // Sin conexión la perilla vuelve a su lugar: no puede parecer que se movió.
    if (!this.#say({ type: "shift", song, number, shift })) return this.drop();
    this.#timer = setTimeout(() => this.#send(), EVERY);
  }

  #update() {
    const own = this.#flying.map(({ shift }) => shift);
    if (this.#waiting) own.push(this.#waiting);
    this.#shown = this.#told && own.reduce(shifted, this.#told.mix);
    this.#changed();
  }

  level({ id }: { id: string }, side: 0 | 1): number {
    const { groups = [], tracks = [] } = this.#told?.mix ?? {};
    const place = [...groups, ...tracks].findIndex((channel) => channel.id === id);
    return place < 0 ? 0 : this.#at(place + 1, side);
  }

  outputLevel(side: 0 | 1): number {
    return this.#at(0, side);
  }

  readonly #at = (place: number, side: number) => (this.#levels[place * 2 + side] ?? 0) / 1000;
}
