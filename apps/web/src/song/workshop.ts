/**
 * El taller: deja hechas las canciones que van en otro tono o a otro tempo, para que al tocar no haya que
 * esperar. Trabaja mientras se usa la app, sin que nadie se lo pida, y para cuando el equipo hace falta para
 * otra cosa.
 */
import { removeOthers } from "../audio/storage";
import { HYMN } from "./demo";
import { library } from "./library";
import { AS_RECORDED, isRecorded, type Manner, savedManner } from "./manner";
import type { Recording } from "./recording";
import { inOrder, isPast, type Setlist } from "./setlist";
import { setlists } from "./setlists";
import { HYMN_TRACKS, prepareTracks, type Tracks, tracksOf } from "./tracks";
import { areReady, filesIn, VERSIONS } from "./versions";

/** Una canción que alguien va a tocar de una manera que no es la de la grabación. */
export interface Wish {
  id: string;
  tracks: Tracks;
  manner: Manner;
}

const wishId = (song: string, { shift, speed }: Manner) => `${song} ${shift} ${speed}`;

/** Lo que hace falta para lo que viene. Primero los repertorios, desde el más cercano. */
export function wishes(
  songs: readonly Recording[],
  plans: readonly Setlist[],
  hymn: Manner,
  now: Date,
): Wish[] {
  const known = new Map(songs.map((song) => [song.id, song]));
  const found = new Map<string, Wish>();
  const want = (song: string, asked: Manner | undefined) => {
    const recording = known.get(song);
    const isHymn = song === HYMN;
    const manner = asked ?? (isHymn ? hymn : recording?.manner) ?? AS_RECORDED;
    const tracks = isHymn ? HYMN_TRACKS : recording && tracksOf(recording);
    if (!tracks || isRecorded(manner)) return;
    const id = wishId(song, manner);
    // La que ya estaba conserva su lugar: es para algo más cercano.
    if (!found.has(id)) found.set(id, { id, tracks, manner });
  };
  for (const plan of inOrder(plans, now)) {
    if (isPast(plan, now)) continue;
    for (const entry of plan.entries) if ("song" in entry) want(entry.song, entry.manner);
  }
  for (const { id } of [...songs, { id: HYMN }]) want(id, undefined);
  return [...found.values()];
}

/** Cómo va una de ellas. */
export type Making =
  | { step: "ready" }
  /** Todavía no le tocó, o el equipo está ocupado en otra cosa. */
  | { step: "waiting" }
  /** De 0 a 1. */
  | { step: "making"; done: number }
  | { step: "failed"; error: unknown };

/** Lo que se espera después de un cambio, en milisegundos: mientras buscan el tono, tocan varios seguidos. */
const PAUSE = 1200;

class Workshop {
  #list: readonly Wish[] = [];
  #states = new Map<string, Making>();
  readonly #listeners = new Set<() => void>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** Cuántos necesitan el equipo para otra cosa. */
  #held = 0;
  #busy = false;
  #now: { id: string; stop: AbortController } | null = null;

  constructor() {
    for (const shelf of [library, setlists]) shelf.watch(() => this.refresh());
  }

  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Cómo va esa canción, así. Nada, si se toca como se grabó o todavía no se sabe. */
  making(song: string, manner: Manner): Making | null {
    return this.#states.get(wishId(song, manner)) ?? null;
  }

  /** Mientras tanto no trabaja, así el equipo queda libre. Devuelve cómo soltarlo. */
  hold(): () => void {
    this.#held++;
    this.#now?.stop.abort();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.#held--;
      this.refresh();
    };
  }

  /** Se fija qué hace falta ahora, y sigue con eso. */
  refresh = () => {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.#review().catch(() => {}), PAUSE);
  };

  async #review() {
    if (this.#held > 0) return;
    const [songs, plans] = [await library.all(), await setlists.all()];
    this.#list = wishes(songs, plans, savedManner(HYMN), new Date());
    const wanted = new Set(this.#list.map(({ id }) => id));
    // Si buscan otro tono, el de recién ya no hace falta.
    if (this.#now && !wanted.has(this.#now.id)) this.#now.stop.abort();
    for (const [id, { step }] of this.#states) {
      // Lo que no se pudo hacer se intenta de nuevo: quizás hicieron lugar.
      if (!wanted.has(id) || step === "failed") this.#states.delete(id);
    }
    for (const id of wanted) if (!this.#states.has(id)) this.#states.set(id, { step: "waiting" });
    this.#tell();
    // Si ya estaba trabajando, sigue con la lista nueva.
    if (this.#busy) return;
    this.#busy = true;
    await this.#work().finally(() => {
      this.#busy = false;
    });
  }

  async #work() {
    await this.#clean();
    for (;;) {
      const next = this.#list.find(({ id }) => this.#states.get(id)?.step === "waiting");
      if (!next || this.#held > 0) return;
      const { id, tracks, manner } = next;
      const stop = new AbortController();
      this.#now = { id, stop };
      try {
        if (!(await areReady(tracks.stems, manner))) {
          this.#set(id, { step: "making", done: 0 });
          await prepareTracks(tracks, manner, {
            signal: stop.signal,
            onProgress: ({ done }) => this.#set(id, { step: "making", done }),
          });
        }
        this.#set(id, { step: "ready" });
      } catch (error) {
        this.#set(id, stop.signal.aborted ? { step: "waiting" } : { step: "failed", error });
      } finally {
        this.#now = null;
      }
    }
  }

  /** Las que ya no van a tocar ocupan tanto como la canción. */
  #clean() {
    const kept = new Set(this.#list.flatMap(({ tracks, manner }) => filesIn(tracks.stems, manner)));
    return removeOthers(VERSIONS, (file) => kept.has(file));
  }

  #set(id: string, state: Making) {
    const before = this.#states.get(id);
    // Si la dejaron de necesitar, ya no figura.
    if (!before) return;
    const percent = (one: Making) =>
      one.step === "making" ? Math.floor(one.done * 100) : one.step;
    if (percent(before) === percent(state)) return;
    this.#states.set(id, state);
    this.#tell();
  }

  #tell() {
    for (const listener of this.#listeners) listener();
  }
}

export const workshop = new Workshop();
