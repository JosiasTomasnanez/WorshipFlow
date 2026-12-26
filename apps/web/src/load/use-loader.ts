import { useCallback, useEffect, useRef, useState } from "react";
import {
  type Arrived,
  Brought,
  clashing,
  restoreSetlist,
  restoreSong,
  restoreVoice,
  standing,
} from "../copy/restore";
import { library } from "../song/library";
import type { Recording } from "../song/recording";
import type { Setlist } from "../song/setlist";
import { include, includeMissing, setlists } from "../song/setlists";
import { useHeldWorkshop } from "../song/workshop";
import { ownWords } from "../voice/own";
import { allOf, type Batch, batches, type Distant, fromAfar, loaded, Unreached } from "./batches";
import { type Bundle, type Chosen, collect, type Refused } from "./collect";
import { told } from "./compose";
import { type LoadProgress, loadSong } from "./load-song";
import { isFull, unloaded } from "./reasons";

/** Cómo terminó una canción. */
export interface Outcome {
  title: string;
  song: Recording | null;
  /** Qué pasó, si no se pudo. */
  problem?: string;
  /** No hizo falta copiarla, o eligieron dejar la que estaba. */
  kept?: boolean;
}

export type Loader =
  | { step: "choose" }
  /** Con varios ZIP, cuál y cuántos van. */
  | { step: "opening"; name?: string; at?: number; of?: number }
  /** Baja uno de la carpeta compartida. `part` va de 0 a 1. */
  | { step: "bringing"; name: string; at: number; of: number; part: number }
  /** Lo que trajeron ya está en este equipo, pero distinto. Hay que elegir con cuál se quedan. */
  | { step: "asking"; names: readonly string[]; answer: (replace: boolean) => void }
  | { step: "loading"; at: number; of: number; now: LoadProgress }
  | {
      step: "done";
      outcomes: readonly Outcome[];
      refused: readonly Refused[];
      /** Los repertorios que vinieron con las canciones. */
      setlists: readonly Setlist[];
      /** Vino la voz guía que grabaron en otro equipo. */
      voice: boolean;
      /** Las que no hizo falta cargar: su ZIP es uno de antes. */
      already: readonly Recording[];
      /** Los ZIP que quedaron sin abrir, porque se llenó el equipo. */
      unfinished: number;
    };

/** Está trabajando: no conviene irse, ni que se apague la pantalla. */
export const isBusy = ({ step }: Loader) =>
  step === "opening" || step === "bringing" || step === "loading";

/** Cada cuánto se redibuja, en milisegundos. El equipo está ocupado en algo más importante. */
const PACE = 120;
/** Si abrir un ZIP tarda más que esto, en milisegundos, está bajando de la nube, y hay que decirlo. */
const A_WHILE = 400;

const titleOf = ({ name, tracks, tags }: Bundle) =>
  told(
    name,
    tracks.map(({ path }) => path),
    tags,
  ).title;

const nameOf = ({ title, name }: Distant) => title ?? told(name, []).title;

/** Carga una canción atrás de otra, y cuenta cómo va. Si son para un repertorio, las suma. */
export function useLoader(setlist: string) {
  const [state, setState] = useState<Loader>({ step: "choose" });
  const leaving = useRef<AbortController | null>(null);
  useHeldWorkshop(isBusy(state));

  const abandon = useCallback(() => {
    leaving.current?.abort();
    leaving.current = null;
  }, []);
  useEffect(() => abandon, [abandon]);
  /** La limpieza lleva un par de segundos y sigue sola: si eligen otra, espera su turno. */
  const cancel = () => {
    abandon();
    setState({ step: "choose" });
  };

  const run = async (choosing: Promise<readonly Batch[]>) => {
    abandon();
    const mine = new AbortController();
    leaving.current = mine;
    const { signal } = mine;
    let drawn = 0;
    /** Lo que llega de una carga que se dejó no se muestra. */
    const show = (next: Loader) => {
      if (leaving.current === mine) setState(next);
    };
    show({ step: "opening" });

    const outcomes: Outcome[] = [];
    const brought: Setlist[] = [];
    const refused: Refused[] = [];
    let voice = false;
    const undecided: { copy: Arrived; distant: Distant | undefined }[] = [];
    const known = new Brought();
    /** Las que otra copia de esta misma tanda ya trajo más nuevas. */
    const outdated: string[] = [];
    const current = (copy: Arrived) => {
      const left = known.rest(copy);
      const ids = (one: Arrived) => one.songs.map(({ recording }) => recording.id);
      outdated.push(...ids(copy).filter((id) => !ids(left).includes(id)));
      return left;
    };
    /** Las que ya estaban antes de empezar. Si eligieron un solo ZIP no se miran: es para cargarlo de nuevo. */
    let here: readonly Recording[] = [];
    const already: Recording[] = [];
    const skip = async (songs: readonly Recording[]) => {
      already.push(...songs);
      if (setlist) await includeMissing(setlist, songs).catch(() => {});
    };
    /** Cuántas canciones son, por lo que se sabe hasta ahora: un ZIP puede traer varias. */
    let of = 0;
    let full = false;
    let unfinished = 0;
    let step: LoadProgress["step"] | null = null;
    const follow = (now: LoadProgress) => {
      const time = performance.now();
      // Lo que recién empieza se muestra siempre: puede pasar un rato hasta el próximo aviso.
      const starts = now.step !== step || now.tracks.every(({ part }) => part === 0);
      if (!starts && time - drawn < PACE) return;
      step = now.step;
      drawn = time;
      show({ step: "loading", at: outcomes.length, of, now });
    };
    const attempt = async (title: string, work: () => Promise<Omit<Outcome, "title">>) => {
      signal.throwIfAborted();
      try {
        const outcome = await work();
        outcomes.push({ title, ...outcome });
        // Si no se pudo, falta elegirla a mano: la canción ya está.
        if (setlist && outcome.song) await include(setlist, outcome.song).catch(() => {});
      } catch (error) {
        signal.throwIfAborted();
        full ||= isFull(error);
        outcomes.push({ title, song: null, problem: unloaded(error) });
      }
    };
    /** Si prefieren lo que ya estaba, no se toca nada de eso. */
    const ask = (names: readonly string[]) =>
      new Promise<boolean>((answer, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        show({ step: "asking", names, answer });
      });
    /** Lo que se armó con la app en otro equipo. */
    const bring = async (copy: Arrived, replace: boolean) => {
      for (const song of copy.songs) {
        const { title, id, tracks } = song.recording;
        await attempt(title, async () => {
          const now = await standing(song, copy);
          const change = replace || known.older(id, copy);
          if (now === "same") known.note(id, copy);
          if (now === "same" || (now === "different" && !change)) {
            return { song: await library.find(id), kept: true };
          }
          const onProgress = (parts: readonly number[]) =>
            follow({
              title,
              step: "copying",
              tracks: tracks.map(({ name }, index) => ({ name, part: parts[index] ?? 0 })),
            });
          const restored = await restoreSong(song, copy, { onProgress, signal });
          known.note(id, copy);
          return { song: restored };
        });
      }
      for (const one of copy.setlists) {
        signal.throwIfAborted();
        const now = await setlists.find(one.id);
        const change = !now || replace || known.older(one.id, copy);
        if (change) await restoreSetlist(one);
        if (change || JSON.stringify(now) === JSON.stringify(one)) known.note(one.id, copy);
        const at = brought.findIndex(({ id }) => id === one.id);
        brought.splice(at < 0 ? brought.length : at, 1, change ? one : now);
      }
      if (copy.voice) {
        voice = true;
        const here = await ownWords.all();
        if (here.length === 0 || replace || known.olderVoice(copy)) {
          await restoreVoice(copy.voice);
          known.noteVoice(copy);
        }
      }
    };
    const many = ({ songs }: Arrived) => songs.length;
    const total = (counts: readonly number[]) => counts.reduce((sum, one) => sum + one, 0);
    /** Trae uno de la carpeta compartida, y cuenta cuánto falta. */
    const fetched = async (distant: Distant, after: number): Promise<Chosen[]> => {
      const at = outcomes.length;
      const shown = { name: nameOf(distant), at, of: at + 1 + after };
      const onProgress = (part: number) => {
        const time = performance.now();
        if (part > 0 && part < 1 && time - drawn < PACE) return;
        drawn = time;
        show({ step: "bringing", ...shown, part });
      };
      onProgress(0);
      const file = await distant.bring({ signal, onProgress });
      show({ step: "opening", ...shown });
      return [{ path: distant.name, file }];
    };
    /** Abre una tanda y carga lo que trae. `after` son las que quedan para después. */
    const go = async ({ files, zip, distant }: Batch, after: number) => {
      const found = await collect(distant ? await fetched(distant, after) : files);
      signal.throwIfAborted();
      refused.push(...found.refused);
      const copies = found.copies.map(current);
      of = outcomes.length + found.bundles.length + total(copies.map(many)) + after;
      for (const copy of copies) {
        // Se pregunta una sola vez, al final: pueden haber dejado el celu cargando solo.
        const sure = distant?.replace ?? false;
        const doubts = sure ? [] : await clashing([copy], known, new Date());
        if (doubts.length > 0) undecided.push({ copy, distant });
        else await bring(copy, sure);
      }
      for (const [at, bundle] of found.bundles.entries()) {
        const before = loaded(here, zip, at);
        if (before) {
          await skip([before]);
          of--;
          continue;
        }
        if (full) {
          unfinished++;
          return;
        }
        const source = zip && { ...zip, at, of: found.bundles.length };
        await attempt(titleOf(bundle), async () => ({
          song: await loadSong(bundle, { source, onProgress: follow, signal }),
        }));
      }
    };
    try {
      const all = await choosing;
      if (all.length > 1) here = await library.all();
      const pending: Batch[] = [];
      for (const batch of all) {
        const songs = allOf(here, batch);
        if (songs) await skip(songs);
        else pending.push(batch);
      }
      for (const [index, batch] of pending.entries()) {
        signal.throwIfAborted();
        const after = pending.length - index - 1;
        const { name = "" } = batch.zip ?? {};
        const opening = () =>
          show({
            ...{ step: "opening", name: name && told(name, []).title },
            ...{ at: outcomes.length, of: outcomes.length + 1 + after },
          });
        // Lo que ya está en el equipo se abre en un instante, y no llega a verse.
        const wait = batch.distant ? 0 : setTimeout(opening, index === 0 ? 0 : A_WHILE);
        const before = [outcomes, refused, undecided, already, outdated].map(
          ({ length }) => length,
        );
        try {
          await go(batch, after).finally(() => clearTimeout(wait));
        } catch (error) {
          signal.throwIfAborted();
          if (!(error instanceof Unreached)) throw error;
          const title = error.ends ? "" : (batch.distant?.title ?? name);
          outcomes.push({ title, song: null, problem: unloaded(error) });
          // Lo que ya se cargó, queda.
          if (error.ends) break;
        }
        const [first = 0, refusals, doubts, skipped, passed] = before;
        const mine = [...outcomes.slice(first).map(({ song }) => song), ...already.slice(skipped)];
        const whole = refused.length === refusals && undecided.length === doubts;
        if (whole && mine.every((song) => song !== null)) {
          batch.distant?.onLoaded([...mine.map(({ id }) => id), ...outdated.slice(passed)]);
        }
        if (full) {
          unfinished += after + undecided.length;
          break;
        }
      }
      if (undecided.length > 0 && !full) {
        const copies = undecided.map(({ copy }) => copy);
        const replace = await ask(await clashing(copies, known, new Date()));
        show({ step: "opening" });
        of = outcomes.length + total(copies.map(many));
        for (const { copy, distant } of undecided) {
          const [first, passed] = [outcomes.length, outdated.length];
          await bring(current(copy), replace);
          const mine = outcomes.slice(first).map(({ song }) => song);
          if (mine.every((song) => song !== null)) {
            distant?.onLoaded([...mine.map(({ id }) => id), ...outdated.slice(passed)]);
          }
        }
      }
    } catch (error) {
      if (!signal.aborted) outcomes.push({ title: "", song: null, problem: unloaded(error) });
    }
    const nothing =
      !voice && outcomes.length + refused.length + brought.length + already.length === 0;
    show(
      nothing
        ? { step: "choose" }
        : { step: "done", outcomes, refused, setlists: brought, voice, already, unfinished },
    );
  };

  const start = (choosing: Promise<readonly Chosen[]>) => run(choosing.then(batches));
  const startFromAfar = (distant: readonly Distant[]) =>
    run(Promise.resolve(distant.map(fromAfar)));
  const again = () => setState({ step: "choose" });
  return { state, start, startFromAfar, cancel, again };
}
