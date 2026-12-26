/**
 * Las canciones que se están separando. Lleva minutos, así que sigue sola: mientras tanto se usa la app para otra cosa,
 * y si la cierran, al abrirla retoma desde donde quedó. Va de a una, y para cuando el equipo hace falta para tocar.
 */
import { useSyncExternalStore } from "react";
import type { TrackProgress } from "../load/load-song";
import { unloaded } from "../load/reasons";
import type { Stage } from "../load/use-builder";
import { workshop } from "../song/workshop";
import { recall, remember } from "../ui/memory";
import { shell } from "../ui/shell";
import { dropNotes, separate } from "./separate";

const KEY = "separando";
/** Si se corta siempre, seguir probando cerraría la app cada vez que la abren. */
const ENOUGH = 3;
/** Desde cuántas veces se sospecha que fue por falta de memoria. */
const SUSPICIOUS = 2;
/** Cada cuánto se cuenta cómo va, en milisegundos. El equipo está ocupado en algo más importante. */
const PACE = 120;

interface Waiting {
  id: string;
  title: string;
  /** Cuántas veces se abrió la app con esta a medio hacer, sin que haya avanzado nada desde la anterior. */
  opened: number;
}

export type Splitting = Pick<Waiting, "id" | "title"> &
  (
    | { step: "waiting" }
    | {
        step: "working";
        tracks: readonly TrackProgress[];
        stage: Stage;
        /** El equipo hace falta para otra cosa. Sigue sola después. */
        paused: boolean;
      }
    | { step: "failed"; problem: string }
    | { step: "done" }
  );

/** Puede venir de otra versión. */
function read(saved: unknown): Waiting[] {
  if (!Array.isArray(saved)) return [];
  return saved.flatMap((one: Partial<Waiting> | null) =>
    typeof one?.id === "string" && typeof one.title === "string"
      ? [{ id: one.id, title: one.title, opened: Number(one.opened) || 0 }]
      : [],
  );
}

const START: Stage = { doing: "Preparando la canción", part: 0 };

export class Splitter {
  #queue: Waiting[] = [];
  /** Las que ya terminaron, bien o mal, hasta que las vean. */
  #over = new Map<string, Splitting>();
  #going: Extract<Splitting, { step: "working" }> | null = null;
  #stop: AbortController | null = null;
  #held = 0;
  #soon: ReturnType<typeof setTimeout> | null = null;
  #all: readonly Splitting[] = [];
  readonly #listeners = new Set<() => void>();
  readonly #separate: typeof separate;

  constructor(work = separate) {
    this.#separate = work;
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Primero la que se está separando, después las que esperan, y al final las que terminaron. */
  readonly all = () => this.#all;

  add({ id, title }: { id: string; title: string }) {
    this.#over.delete(id);
    if (!this.#queue.some((one) => one.id === id)) this.#queue.push({ id, title, opened: 0 });
    this.#save();
    void this.#go();
  }

  cancel(id: string) {
    const first = this.#queue[0]?.id === id;
    this.#queue = this.#queue.filter((one) => one.id !== id);
    this.#save();
    if (first && this.#stop) this.#stop.abort();
    else this.#tell();
  }

  /** Ya la vieron. */
  forget(id: string) {
    if (this.#over.delete(id)) this.#tell();
  }

  /** Al abrir la app: lo que había quedado por la mitad. */
  resume() {
    if (this.#queue.length > 0) return;
    this.#queue = read(recall(KEY));
    const [first] = this.#queue;
    if (!first) {
      void dropNotes();
      return;
    }
    first.opened++;
    if (first.opened > ENOUGH) {
      this.#end(first, "Se cortó varias veces. Cerrá las otras apps y probá de nuevo.");
    }
    this.#save();
    void this.#go();
  }

  /** Hasta que se lo suelte no trabaja, y el equipo queda libre. */
  readonly hold = (): (() => void) => {
    this.#held++;
    this.#stop?.abort();
    this.#tell();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.#held--;
      void this.#go();
    };
  };

  async #go() {
    if (this.#stop) return this.#tell();
    if (this.#held > 0) {
      shell?.working(false);
      return this.#tell();
    }
    const [next] = this.#queue;
    if (!next) {
      this.#going = null;
      shell?.working(false);
      return this.#tell();
    }
    const { id, title } = next;
    const stop = new AbortController();
    this.#stop = stop;
    if (this.#going?.id !== id) {
      this.#going = { id, title, step: "working", tracks: [], stage: START, paused: false };
    }
    const free = workshop.hold();
    shell?.working(true);
    this.#tell();
    try {
      const done = await this.#separate(id, {
        signal: stop.signal,
        careful: next.opened >= SUSPICIOUS,
        onNoted: () => {
          if (next.opened === 0 || stop.signal.aborted) return;
          next.opened = 0;
          this.#save();
        },
        onProgress: (tracks, stage) => {
          if (stop.signal.aborted || !this.#going) return;
          this.#going = { ...this.#going, tracks, stage };
          this.#soon ??= setTimeout(() => {
            this.#soon = null;
            this.#tell();
          }, PACE);
        },
      });
      this.#end(next);
      // La borraron, o ya estaba: no hay nada para contar.
      if (!done) this.#over.delete(id);
    } catch (error) {
      if (!stop.signal.aborted) this.#end(next, unloaded(error));
    } finally {
      free();
      this.#stop = null;
    }
    if (this.#queue.length === 0) await dropNotes();
    void this.#go();
  }

  #end(one: Waiting, problem?: string) {
    const { id, title } = one;
    this.#queue = this.#queue.filter((other) => other !== one);
    this.#over.set(
      id,
      problem ? { id, title, step: "failed", problem } : { id, title, step: "done" },
    );
    this.#save();
  }

  #save() {
    remember(KEY, this.#queue.length > 0 ? this.#queue : null);
  }

  #tell() {
    const [first, ...others] = this.#queue;
    const waiting = ({ id, title }: Waiting): Splitting => ({ id, title, step: "waiting" });
    this.#all = [
      ...(first && this.#going?.id === first.id
        ? [{ ...this.#going, paused: this.#held > 0 }]
        : [first].flatMap((one) => (one ? [waiting(one)] : []))),
      ...others.map(waiting),
      ...this.#over.values(),
    ];
    for (const listener of this.#listeners) listener();
  }
}

export const splitter = new Splitter();

export const useSplittings = () => useSyncExternalStore(splitter.subscribe, splitter.all);

export const useSplitting = (id: string) => useSplittings().find((one) => one.id === id);

/** Si hay alguna separándose ahora. */
export const useIsSplitting = () =>
  useSyncExternalStore(splitter.subscribe, () => {
    const [first] = splitter.all();
    return first?.step === "working" && !first.paused;
  });
