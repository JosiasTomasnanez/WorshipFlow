import type { ListHands, SongHands } from "../live/hands";
import type { Lineup } from "../live/lineup";
import { look, QUIET, STILL, type View } from "../live/look";
import type { Song } from "../song/demo";
import { SharedClock } from "./clock";
import { forward, type Moment } from "./forward";
import { RemoteMix } from "./remote-mix";
import { factsOf, type ListTap, songHands, type Tap, type With } from "./taps";
import { type Down, type Now, REPLACED, type Turn, type Up, WRONG_CODE } from "./wire";

/** Quién mira, para el que dirige. */
export interface Me {
  /** El mismo cada vez que se entra desde este equipo. */
  token: string;
  name: string;
  device: string;
}

export type Socket = Pick<
  WebSocket,
  "send" | "close" | "readyState" | "onopen" | "onmessage" | "onclose"
>;
/** `WebSocket.OPEN`, que no existe donde corren las pruebas. */
const OPEN = 1;

/**
 * Con `lost` se cortó, y se está probando de nuevo. Con las otras dos no se insiste: `refused` es que el
 * código no era, y `moved`, que este mismo equipo entró desde otra pestaña.
 */
export type Link = "joining" | "in" | "lost" | "refused" | "moved";

/** Cada cuánto se compara la hora, en milisegundos. */
const ASK_EVERY = 2500;
/** Y cuántas veces seguidas: la primera despierta al wifi del otro equipo, y las demás van más rápido. */
const IN_A_ROW = 3;
/** Sin ninguna noticia en este rato, se cortó, aunque el equipo todavía no se haya dado cuenta. */
const SILENCE = 7000;
const RETRY = 1000;
/** Cuántas canciones se guardan: la de ahora, la que viene y la de antes. */
const KEPT = 3;

const nowhere: Moment = { status: STILL, heard: 0 };

/**
 * Una pantalla que sigue al equipo que dirige. Sabe a qué hora iba por dónde, y desde ahí sigue sola: si el
 * wifi se demora o se corta un rato, no se nota.
 */
export class Follower {
  readonly #me: Me;
  readonly #connect: () => Socket;
  readonly #clock = new SharedClock();
  readonly #songs = new Map<number, Song>();
  #socket: Socket | null = null;
  #link: Link = "joining";
  #turn: Turn | null = null;
  #now: Now | null = null;
  /** Lo último que llegó mientras sonaba. */
  #going: Now | null = null;
  #you = { may: false, wishes: false };
  #lineup: Lineup | null = null;
  /** La mezcla del equipo que dirige, si la tiene a la vista. */
  readonly mix = new RemoteMix(
    (up) => this.#say(up.type === "shift" ? { ...up, at: this.#time() } : up),
    () => this.#tell(),
  );
  /** Cuándo llegó algo por última vez, y cuándo se preguntó la hora. */
  #heard = 0;
  #asked = 0;
  #left = 0;
  #retry: ReturnType<typeof setTimeout> | undefined;
  readonly #watch: ReturnType<typeof setInterval>;
  readonly #listeners = new Set<() => void>();
  #version = 0;

  constructor(me: Me, connect: () => Socket) {
    this.#me = me;
    this.#connect = connect;
    this.#open();
    this.#watch = setInterval(() => this.#check(), 500);
  }

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };
  /** Cambia con todo lo que no va siguiendo a la música. */
  readonly version = () => this.#version;

  #tell() {
    this.#version++;
    for (const listener of this.#listeners) listener();
  }

  get link(): Link {
    return this.#link;
  }

  /** Lo que está en escena, o `null` si no hay ninguna canción abierta. */
  get turn(): Turn | null {
    return this.#turn;
  }

  get song(): Song | null {
    return this.#songs.get(this.#turn?.song ?? -1) ?? null;
  }

  get lineup(): Lineup | null {
    return this.#lineup;
  }

  /** Si puede manejar, o lo pidió. */
  get you() {
    return this.#you;
  }

  /** Lo que muestra la pantalla ahora. Solo hay si hay una canción. */
  view(): View {
    const { status, heard } = this.#here();
    return look(this.song as Song, status, heard, this.#current?.intent ?? QUIET);
  }

  /** Cuadro que se está oyendo en el equipo que dirige. */
  position(): number {
    return this.#here().heard;
  }

  /**
   * Por dónde va, con todo lo que hace falta para seguir desde ahí. Si a ese equipo se le frenó el sonido, por
   * ejemplo porque lo llamaron, es por dónde iría la banda, que no paró.
   */
  moment(): Moment {
    const now = this.#current;
    const going = now?.intent.asleep ? this.#going : null;
    return going && going.song === now?.song ? this.#from(going) : this.#here();
  }

  /** Lo que se sabe de la que está en escena. */
  get #current(): Now | null {
    return this.#now?.song === this.#turn?.song ? this.#now : null;
  }

  #here(): Moment {
    const now = this.#current;
    const { timeline } = this.song ?? {};
    if (!now || !timeline) return nowhere;
    return now.still ? now : this.#from(now);
  }

  #from(now: Now): Moment {
    const { timeline } = this.song as Song;
    return forward(timeline, now, ((this.#time() - now.at) * timeline.sampleRate) / 1000);
  }

  /** La hora del reloj compartido. */
  #time(): number {
    return performance.now() + (this.#clock.ahead ?? 0);
  }

  /** Cómo se maneja la canción desde acá, y el repertorio. */
  readonly hands: SongHands = songHands((tap) => this.#tap(tap));
  readonly list: ListHands = this.#listHands();

  #listHands(): ListHands {
    const known = () => this.#turn;
    const named = (list: ListTap) => (index: number | null) => {
      const row = this.#lineup?.rows[index ?? -1];
      if (row) this.#tap({ list, with: row.id });
    };
    return {
      get at() {
        return known()?.at ?? 0;
      },
      get next() {
        return known()?.next ?? null;
      },
      get previous() {
        return known()?.previous ?? null;
      },
      get running() {
        return known()?.running ?? false;
      },
      get sounding() {
        return known()?.sounding ?? false;
      },
      pick: named("pick"),
      goTo: named("goTo"),
      passNow: () => named("passNow")(known()?.next ?? null),
      cancel: () => this.#tap({ list: "cancel" }),
      link: (on: With) => this.#tap({ list: "link", with: on }),
    };
  }

  #tap(tap: Tap) {
    const song = this.#turn?.song;
    if (!this.song || song == null) return;
    this.#say({ type: "tap", at: this.#time(), song, saw: factsOf(this.view()), tap });
  }

  /** Pide manejar, o se arrepiente. */
  wish(on: boolean) {
    this.#say({ type: "wish", on });
  }

  /** Cómo lo ve el que dirige. */
  rename(name: string) {
    this.#me.name = name;
    this.#say({ type: "hello", ...this.#me });
  }

  /** Contesta si salió. */
  #say(up: Up): boolean {
    // Al volver a probar todavía figura adentro, y la conexión nueva no está lista.
    if (this.#socket?.readyState !== OPEN) return false;
    if (this.#link !== "in" && up.type !== "hello") return false;
    this.#socket.send(JSON.stringify(up));
    return true;
  }

  /** Vuelve a probar ahora, sin esperar. Al desbloquear el celu, la conexión de antes ya no sirve. */
  hurry() {
    if (this.#link === "refused" || this.#link === "moved") return;
    if (!this.#socket || performance.now() - this.#heard > ASK_EVERY + RETRY) this.#open();
  }

  close() {
    clearInterval(this.#watch);
    this.mix.watch(false);
    this.#drop();
  }

  #drop() {
    clearTimeout(this.#retry);
    const socket = this.#socket;
    this.#socket = null;
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.close();
  }

  #open() {
    this.#drop();
    const socket = this.#connect();
    this.#socket = socket;
    this.#heard = performance.now();
    socket.onopen = () => {
      this.#heard = performance.now();
      socket.send(JSON.stringify({ type: "hello", ...this.#me } satisfies Up));
      this.mix.drop();
      this.#ask(IN_A_ROW);
    };
    socket.onmessage = ({ data }) => {
      this.#heard = performance.now();
      this.#read(String(data));
    };
    socket.onclose = ({ code }) => {
      this.#socket = null;
      if (code === WRONG_CODE) return this.#become("refused");
      if (code === REPLACED) return this.#become("moved");
      this.#lose();
    };
  }

  #lose() {
    if (this.#link === "in") this.#become("lost");
    clearTimeout(this.#retry);
    this.#retry = setTimeout(() => this.#open(), RETRY);
  }

  #become(link: Link) {
    if (link === this.#link) return;
    this.#link = link;
    if (link === "in") this.mix.joined();
    this.#tell();
  }

  #check() {
    if (!this.#socket) return;
    const now = performance.now();
    if (now - this.#heard > SILENCE) {
      this.#drop();
      this.#lose();
    } else if (now - this.#asked > ASK_EVERY) this.#ask(IN_A_ROW);
  }

  /** Pregunta la hora tantas veces, una atrás de la otra. */
  #ask(times: number) {
    if (this.#socket?.readyState !== OPEN) return;
    this.#asked = performance.now();
    this.#left = times - 1;
    this.#socket.send(`t ${this.#asked}`);
  }

  #read(message: string) {
    if (message.startsWith("t ")) {
      const [, sent, there] = message.split(" ").map(Number) as [number, number, number];
      this.#clock.add({ sent, there, back: performance.now() });
      if (this.#left > 0) this.#ask(this.#left);
    } else {
      this.#learn(JSON.parse(message));
    }
    if (this.#link !== "in" && this.#turn && this.#clock.ahead !== null) this.#become("in");
  }

  #learn(news: Down) {
    // Es lo único que llega todo el tiempo, y la pantalla ya lo mira en cada cuadro.
    if (news.type === "now") {
      this.#now = news;
      if (!news.still) this.#going = news;
      return;
    }
    if (news.type === "mix" || news.type === "levels") return this.mix.learn(news);
    if (news.type === "song") {
      this.#songs.delete(news.number);
      this.#songs.set(news.number, news.song);
      for (const old of [...this.#songs.keys()].slice(0, -KEPT)) this.#songs.delete(old);
    } else if (news.type === "list") this.#lineup = news.lineup;
    else if (news.type === "turn") this.#turn = news;
    else this.#you = { may: news.may, wishes: news.wishes };
    this.#tell();
  }
}
