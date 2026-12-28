import type { ListHands } from "../live/hands";
import type { View } from "../live/look";
import type { Stage } from "../live/stage";
import type { Song } from "../song/demo";
import { type Entrance, entranceAfter } from "./entrance";
import type { Follower } from "./follower";

/** Con cuánto tiempo se elige por dónde entrar, en segundos: hay que ir a buscar esa parte de cada pista. */
const LEAD = 0.6;
/** Si no llegó a estar lista, la próxima vez se le da más. */
const MORE = 1.6;
/** Y lo menos que tiene que faltar para dejarlo pedido con la hora exacta. */
const MARGIN = 0.08;
/** Después de tantos segundos sin poder entrar, algo anda mal: queda todo listo para empezar a mano. */
const PATIENCE = 12;

/** Lo que hay para tocar en este equipo. */
export interface Own {
  song: Song;
  /** `null` mientras se la abre. */
  stage: Stage | null;
}

export type ListOf = Pick<ListHands, "at" | "pick" | "sounding">;
/** Una canción del repertorio, si está en este equipo. */
export interface Row {
  id: string;
  song: Song | null;
}

/**
 * Es la misma, y va igual: el mismo orden, el mismo tono y el mismo tempo. Si no, lo que en un equipo es el coro
 * en el otro puede ser cualquier cosa.
 */
export function matches(theirs: Song, ours: Song): boolean {
  const [one, other] = [theirs.timeline, ours.timeline];
  return (
    theirs.id === ours.id &&
    theirs.key === ours.key &&
    one.sampleRate === other.sampleRate &&
    one.length === other.length &&
    one.sections.length === other.sections.length &&
    one.sections.every(({ start }, index) => start === other.sections[index]?.start)
  );
}

/** Dónde está en este equipo la que tienen en escena allá. `null` si no está. */
export function placeOf(follower: Follower, rows: readonly Row[]): number | null {
  const { turn, song, lineup } = follower;
  if (!turn || !song) return null;
  const id = lineup?.rows[turn.at]?.id;
  const same = rows.findIndex((row) => row.id === id && row.song?.id === song.id);
  const place = same < 0 ? rows.findIndex((row) => row.song?.id === song.id) : same;
  return place < 0 ? null : place;
}

/**
 * El equipo de respaldo: tiene las mismas canciones, sigue en silencio al que dirige y, cuando se lo piden, entra
 * en el compás que viene. No entra nunca solo: si lo que se cortó fue el wifi, el otro sigue sonando.
 */
export class Relief {
  readonly follower: Follower;
  readonly #onTaken: () => void;
  /** Desde cuándo se está por entrar, y con cuánto tiempo se elige por dónde. */
  #taking: { since: number; lead: number } | null = null;
  #plan: (Entrance & { at: number }) | null = null;
  /** Ya quedó pedido, y cuándo suena. */
  #enters = 0;
  readonly #listeners = new Set<() => void>();
  #version = 0;

  constructor(follower: Follower, onTaken: () => void) {
    this.follower = follower;
    this.#onTaken = onTaken;
    follower.subscribe(this.#tell);
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
  readonly version = () => this.#version;

  readonly #tell = () => {
    this.#version++;
    for (const listener of this.#listeners) listener();
  };

  get taking(): boolean {
    return this.#taking !== null || this.#enters > 0;
  }

  /** Lo que se ve acá: por dónde va el otro. `null` si allá hay otra cosa. */
  view(song: Song): View | null {
    const theirs = this.follower.song;
    return theirs && matches(theirs, song) ? this.follower.view() : null;
  }

  /** Cuadro que se oye en el otro. */
  position(): number {
    return this.follower.position();
  }

  /** Tomar la posta. Si allá no suena nada, este equipo queda parado en la misma parte. */
  take() {
    if (this.taking) return;
    this.#taking = { since: performance.now(), lead: LEAD };
    this.#tell();
  }

  /** Va en cada cuadro de pantalla. */
  tick({ song, stage }: Own, rows: readonly Row[], list: ListOf) {
    const now = performance.now();
    if (this.#enters > 0) {
      if (now >= this.#enters) this.#done();
      return;
    }
    if (!this.#taking) {
      const place = placeOf(this.follower, rows);
      if (place !== null && place !== list.at && !list.sounding) list.pick(place);
      return;
    }
    if (stage) this.#take(song, stage, this.#taking, now);
  }

  #take(song: Song, stage: Stage, taking: { since: number; lead: number }, now: number) {
    const view = this.view(song);
    const { sampleRate } = song.timeline;
    const late = now - taking.since > PATIENCE * 1000;
    if (!this.#plan && view && !late) {
      const { lead } = taking;
      const found = entranceAfter(song.timeline, this.follower.moment(), lead * sampleRate);
      this.#plan = found && { ...found, at: now + (found.wait / sampleRate) * 1000 };
    }
    const plan = this.#plan;
    if (!plan || late) {
      // No hay a qué engancharse: queda parado donde estaba el otro, para empezar con la cuenta.
      if (view) stage.goTo(view.section);
      if (view?.mode === "padOnly") stage.padOnly();
      return this.#done();
    }
    const left = (plan.at - now) / 1000;
    const ready = stage.cue(plan.frame);
    if (ready && left > MARGIN) {
      stage.join(plan.frame, left, plan.status);
      this.#enters = plan.at;
      this.#hush(left);
    } else if (left <= MARGIN) {
      this.#plan = null;
      taking.lead *= MORE;
    }
  }

  /** Si el otro todavía suena y este puede manejarlo, se calla justo cuando entra este. */
  #hush(left: number) {
    const { follower } = this;
    if (follower.link !== "in" || !follower.you.may) return;
    setTimeout(() => follower.hands.pause(), left * 1000);
  }

  #done() {
    this.#taking = null;
    this.#plan = null;
    this.#enters = 0;
    this.#onTaken();
  }

  /** Deja de seguir al otro. */
  close() {
    this.follower.close();
  }
}
