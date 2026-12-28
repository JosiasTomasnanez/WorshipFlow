import { toBase64 } from "./format";
import { type Answer, type Ask, type Offer, PIECE, pieceText, type Take } from "./pass";

/** Cada cuánto se cuenta cómo va, en milisegundos. */
const PACE = 150;

type Hear = (part: number) => void;

/** Un archivo que se está juntando, o que ya está. */
interface Made {
  file: Promise<File>;
  hears: Set<Hear>;
}

/** El otro equipo, visto desde el que da las canciones. */
export interface Taker {
  id: number;
  /** Lo que está llevando ahora. */
  title: string;
  /** Cuánto lleva, de 0 a 1. */
  part: number;
  /** Las que ya llevó enteras. */
  done: readonly string[];
}

/** El que da las canciones: junta cada una en un archivo cuando se la piden, y lo manda de a pedazos. */
export class Lender {
  readonly #offer: () => Promise<Offer>;
  readonly #make: (take: Take, onProgress: Hear) => Promise<File>;
  readonly #made = new Map<string, Made>();
  readonly #files = new Map<string, { file: File; title: string }>();
  readonly #titles = new Map<string, string>();
  /** Lo que se le está contestando a cada uno: va en el orden en que lo pidió. */
  readonly #turns = new Map<number, Promise<void>>();
  #takers: readonly Taker[] = [];
  readonly #listeners = new Set<() => void>();
  /** Un archivo de otra vez no es el mismo, aunque sea de la misma canción. */
  readonly #name = crypto.getRandomValues(new Uint32Array(1)).join("");
  #count = 0;
  #told = 0;

  constructor(offer: () => Promise<Offer>, make: (take: Take, onProgress: Hear) => Promise<File>) {
    this.#offer = offer;
    this.#make = make;
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
  readonly takers = () => this.#takers;

  #note(id: number, news: Partial<Taker>) {
    const before = this.#takers.find((one) => one.id === id);
    const now = { id, title: "", part: 0, done: [], ...before, ...news };
    this.#takers = before
      ? this.#takers.map((one) => (one.id === id ? now : one))
      : [...this.#takers, now];
    for (const listener of this.#listeners) listener();
  }

  left(id: number) {
    this.#turns.delete(id);
    if (!this.#takers.some((one) => one.id === id && one.title)) return;
    // Lo que ya llevó se sigue viendo.
    this.#note(id, { title: "", part: 0 });
  }

  asked(id: number, ask: Ask, send: (message: string) => void) {
    const before = this.#turns.get(id) ?? Promise.resolve();
    const answer = (what: Answer) => send(JSON.stringify(what));
    const turn = before.then(() => this.#answer(id, ask, answer, send));
    this.#turns.set(
      id,
      turn.catch(() => answer({ type: "failed" })),
    );
  }

  async #answer(
    id: number,
    ask: Ask,
    answer: (what: Answer) => void,
    send: (message: string) => void,
  ) {
    if (ask.type === "songs") {
      const offer = await this.#offer();
      for (const { id, title } of offer.songs) this.#titles.set(id, title);
      this.#note(id, {});
      answer({ type: "songs", offer });
    } else if (ask.type === "take") {
      const title = this.#titles.get(ask.song ?? "") ?? "Los repertorios";
      this.#note(id, { title, part: 0 });
      let last = Number.NEGATIVE_INFINITY;
      const hear = (part: number) => {
        const now = performance.now();
        if (now - last < PACE) return;
        last = now;
        answer({ type: "making", part });
      };
      const file = await this.#prepare(ask, hear);
      const of = this.#nameOf(file, title);
      answer({ type: "ready", of, size: file.size });
    } else {
      const { of, at } = ask;
      const { file, title } = this.#files.get(of) ?? {};
      if (!file || !title || at >= file.size) return answer({ type: "gone" });
      const bytes = await file.slice(at, at + PIECE).arrayBuffer();
      send(pieceText(of, at, toBase64(new Uint8Array(bytes))));
      this.#passed(id, title, (at + bytes.byteLength) / file.size);
    }
  }

  #passed(id: number, title: string, part: number) {
    const now = performance.now();
    if (part < 1 && now - this.#told < PACE) return;
    this.#told = now;
    if (part < 1) return this.#note(id, { title, part });
    const done = this.#takers.find((one) => one.id === id)?.done ?? [];
    this.#note(id, { title: "", part: 0, done: [...new Set([...done, title])] });
  }

  #prepare({ song, setlists, voice }: Take, hear: Hear): Promise<File> {
    const key = JSON.stringify([song, setlists, voice]);
    const known = this.#made.get(key);
    if (known) {
      known.hears.add(hear);
      return known.file;
    }
    const hears = new Set([hear]);
    const tell = (part: number) => {
      for (const one of hears) one(part);
    };
    const file = this.#make({ song, setlists, voice }, tell);
    this.#made.set(key, { file, hears });
    // Si no se pudo, la próxima se prueba de nuevo.
    file.catch(() => this.#made.delete(key));
    return file;
  }

  #nameOf(file: File, title: string): string {
    for (const [name, known] of this.#files) if (known.file === file) return name;
    const name = `${this.#name}-${++this.#count}`;
    this.#files.set(name, { file, title });
    return name;
  }
}
