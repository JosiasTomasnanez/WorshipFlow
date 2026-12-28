import type { Deck } from "../audio/deck";
import { explain } from "../audio/explain";
import type { Song } from "../song/demo";
import type { Click } from "./click";
import type { View } from "./look";
import type { Mix } from "./mix";
import { equipClick, releaseClick } from "./own-click";
import type { PadPlan } from "./pad-plan";
import { Stage } from "./stage";
import { codeFor } from "./timecode";

/** Consigue las pistas y deja la canción lista. */
export type LoadDeck = (context: AudioContext, song: Song, how: LoadOptions) => Promise<Deck>;

export interface LoadOptions {
  onProgress(progress: Loading): void;
  signal: AbortSignal;
  /** Hay otra sonando: que no le saque el equipo. */
  aside: boolean;
}

export interface Loading {
  text: string;
  /** De 0 a 1, si se sabe. */
  done?: number;
}

/** Lo que eligió quien toca: cómo suena una canción, y qué hace el pad en ella. */
export interface Knobs {
  mix: Mix;
  click: Click;
  padPlan: PadPlan;
  /** A qué hora empieza, en el código de tiempo. Sin esto no lo dice: al ensayar, las luces no se mueven. */
  hour?: number | undefined;
}

interface OpenOptions {
  song: Song;
  load: LoadDeck;
  context: AudioContext;
  /** Se pregunta recién cuando está lista: mientras se abría pueden haber movido algo. */
  knobs(): Knobs;
  aside: boolean;
  onChange(opened: Opened): void;
}

/** Una canción abierta, o que se está abriendo. */
export class Opened {
  readonly song: Song;
  stage: Stage | null = null;
  /** Cómo se la vio la última vez. */
  view: View | null = null;
  loading: Loading | null = { text: "Cargando" };
  /** Por qué no se la puede tocar. */
  problem: string | null = null;
  #deck: Deck | null = null;
  readonly #leaving = new AbortController();

  constructor(options: OpenOptions) {
    this.song = options.song;
    void this.#open(options);
  }

  async #open({ song, load, context, knobs, aside, onChange }: OpenOptions) {
    const { signal } = this.#leaving;
    const onProgress = (now: Loading) => {
      if (signal.aborted) return;
      this.loading = now;
      onChange(this);
    };
    const fail = (error: unknown) => {
      if (signal.aborted) return;
      this.problem = explain(error);
      this.loading = null;
      this.stage = null;
      onChange(this);
    };
    try {
      const deck = await load(context, song, { onProgress, signal, aside });
      if (signal.aborted) return deck.close();
      this.#deck = deck;
      await equipClick(deck);
      if (signal.aborted) return;
      // Se cayó del todo: queda el aviso, con el botón para cargarla de nuevo.
      deck.onFail = fail;
      const { mix, click, padPlan, hour } = knobs();
      this.stage = new Stage(song, deck, null, mix, click, padPlan);
      this.stage.setCode(codeFor(mix.outputs, hour));
      this.loading = null;
      onChange(this);
    } catch (error) {
      fail(error);
    }
  }

  /** Suelta los archivos y la memoria: la que sigue los puede necesitar. */
  close() {
    this.#leaving.abort();
    if (this.#deck) releaseClick(this.#deck);
    this.#deck?.close();
    this.#deck = null;
    this.stage = null;
  }
}
