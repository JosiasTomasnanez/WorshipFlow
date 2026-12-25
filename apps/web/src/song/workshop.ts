/**
 * El taller: deja hechas las canciones que van en otro tono o a otro tempo, para que al tocar no haya que
 * esperar. Trabaja mientras se usa la app, sin que nadie se lo pida, y para cuando el equipo hace falta para
 * otra cosa.
 */
import { useEffect, useSyncExternalStore } from "react";
import { explain } from "../audio/explain";
import { removeOthers } from "../audio/storage";
import { HYMN } from "./demo";
import { library } from "./library";
import { AS_RECORDED, isRecorded, type Manner, savedManner } from "./manner";
import type { Recording } from "./recording";
import { type Slowed, savedSlowed } from "./rehearsal";
import { inOrder, isPast, type Setlist } from "./setlist";
import { setlists } from "./setlists";
import { HYMN_TRACKS, prepareTracks, type Tracks, tracksOf } from "./tracks";
import { areReady, filesIn, VERSIONS } from "./versions";

/** Una canción que alguien va a tocar de una manera que no es la de la grabación. */
export interface Wish {
  id: string;
  tracks: Tracks;
  manner: Manner;
  /** Lo que tiene que quedar en el equipo. Cambia si le corrigen una pista. */
  files: readonly string[];
}

const wishId = (song: string, { shift, speed }: Manner) => `${song} ${shift} ${speed}`;

/** Lo que hace falta para lo que viene. Primero los repertorios, desde el más cercano; al final, lo que se ensaya. */
export function wishes(
  songs: readonly Recording[],
  plans: readonly Setlist[],
  hymn: Manner,
  now: Date,
  slowed: readonly Slowed[] = [],
): Wish[] {
  const known = new Map(songs.map((song) => [song.id, song]));
  const found = new Map<string, Wish>();
  const want = (song: string, asked?: Manner) => {
    const recording = known.get(song);
    const isHymn = song === HYMN;
    const manner = asked ?? (isHymn ? hymn : recording?.manner) ?? AS_RECORDED;
    const tracks = isHymn ? HYMN_TRACKS : recording && tracksOf(recording);
    const id = wishId(song, manner);
    // Si ya estaba conserva su lugar: es para algo más cercano.
    if (!tracks || isRecorded(manner) || found.has(id)) return;
    found.set(id, { id, tracks, manner, files: filesIn(tracks.stems, manner) });
  };
  for (const plan of inOrder(plans, now)) {
    if (isPast(plan, now)) continue;
    for (const entry of plan.entries) if ("song" in entry) want(entry.song, entry.manner);
  }
  for (const { id } of [...songs, { id: HYMN }]) want(id);
  for (const { song, manner } of slowed) want(song, manner);
  return [...found.values()];
}

/** Cómo va una de ellas. */
export type Making =
  | { step: "ready" }
  /** Todavía no le tocó, o el equipo está ocupado en otra cosa. */
  | { step: "waiting" }
  /** De 0 a 1. */
  | { step: "making"; done: number }
  | { step: "failed"; problem: string };

const READY: Making = { step: "ready" };
const WAITING: Making = { step: "waiting" };

/** Lo que se espera después de un cambio, en milisegundos: mientras buscan el tono, tocan varios seguidos. */
const PAUSE = 1000;

export class Workshop {
  #list: readonly Wish[] = [];
  readonly #states = new Map<string, Making>();
  readonly #listeners = new Set<() => void>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** Cuántos necesitan el equipo para otra cosa. */
  #held = 0;
  #now: { id: string; stop: AbortController } | null = null;
  #working = false;

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Cómo va esa canción, así. Nada, si se toca como se grabó o todavía no se sabe. */
  making(song: string, manner: Manner): Making | null {
    return this.#states.get(wishId(song, manner)) ?? null;
  }

  /** Hasta que se lo suelte no trabaja, y el equipo queda libre. */
  readonly hold = (): (() => void) => {
    this.#held++;
    this.#now?.stop.abort();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.#held--;
      this.refresh();
    };
  };

  /** Se fija qué hace falta ahora, y sigue con eso. */
  readonly refresh = () => {
    clearTimeout(this.#timer);
    // Si la lista no se puede leer no hay nada que preparar.
    this.#timer = setTimeout(() => this.#review().catch(() => {}), PAUSE);
  };

  async #review() {
    if (this.#held > 0) return;
    const before = new Map(this.#list.map(({ id, files }) => [id, files.join()]));
    const [songs, plans] = [await library.all(), await setlists.all()];
    this.#list = wishes(songs, plans, savedManner(HYMN), new Date(), savedSlowed());
    const same = new Set(
      this.#list.filter(({ id, files }) => before.get(id) === files.join()).map(({ id }) => id),
    );
    // Si buscan otro tono, el de recién ya no hace falta.
    if (this.#now && !same.has(this.#now.id)) this.#now.stop.abort();
    for (const [id, { step }] of this.#states) {
      // Lo que no se pudo hacer se intenta de nuevo: quizás hicieron lugar.
      if (!same.has(id) || step === "failed") this.#states.delete(id);
    }
    for (const { id } of this.#list) if (!this.#states.has(id)) this.#states.set(id, WAITING);
    this.#tell();
    // Si ya estaba trabajando, sigue con la lista nueva.
    if (this.#working) return;
    this.#working = true;
    try {
      await this.#work();
    } finally {
      this.#working = false;
    }
  }

  async #work() {
    let cleaned: readonly Wish[] | null = null;
    while (this.#held === 0) {
      if (cleaned !== this.#list) {
        // Primero el lugar: las que ya no van a tocar ocupan tanto como la canción.
        cleaned = this.#list;
        const kept = new Set(cleaned.flatMap(({ files }) => files));
        await removeOthers(VERSIONS, (file) => kept.has(file));
        continue;
      }
      const next = this.#list.find(({ id }) => this.#states.get(id) === WAITING);
      if (!next) return;
      const stop = new AbortController();
      this.#now = { id: next.id, stop };
      const state = await this.#make(next, stop.signal);
      this.#now = null;
      this.#set(next.id, state);
    }
  }

  async #make({ id, tracks, manner }: Wish, signal: AbortSignal): Promise<Making> {
    try {
      if (await areReady(tracks.stems, manner)) return READY;
      const onProgress = ({ done }: { done: number }) => {
        // Lo que llega de una que se frenó no se muestra.
        if (!signal.aborted) this.#set(id, { step: "making", done });
      };
      onProgress({ done: 0 });
      await prepareTracks(tracks, manner, { signal, onProgress });
      return READY;
    } catch (error) {
      return signal.aborted ? WAITING : { step: "failed", problem: explain(error) };
    }
  }

  #set(id: string, state: Making) {
    const before = this.#states.get(id);
    // Puede que ya no haga falta.
    if (!before || (percent(before) === percent(state) && before.step === state.step)) return;
    this.#states.set(id, state);
    this.#tell();
  }

  #tell() {
    for (const listener of this.#listeners) listener();
  }
}

const percent = (making: Making) => (making.step === "making" ? Math.floor(making.done * 100) : 0);

export const workshop = new Workshop();
for (const shelf of [library, setlists]) shelf.watch(workshop.refresh);

/** Cómo va la canción que se toca así. */
export const useMaking = (song: string, manner: Manner) =>
  useSyncExternalStore(workshop.subscribe, () => workshop.making(song, manner));

/** Mientras `busy`, el taller para: tocando, midiendo el equipo o cargando, todo es para eso. */
export function useHeldWorkshop(busy = true) {
  useEffect(() => (busy ? workshop.hold() : undefined), [busy]);
}
