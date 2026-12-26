import { WRONG_CODE } from "../band/wire";
import { Unreached } from "../load/batches";
import { fromBase64 } from "./format";
import { type Answer, type Ask, type Offer, PIECE, readAnswer, readPiece, type Take } from "./pass";

/** Cuánto se espera a llegar al otro equipo, y a que conteste. En milisegundos. */
const REACH = 6000;
const PATIENCE = 8000;
/** Para juntar un archivo grande puede tardar más entre un aviso y otro. */
const MAKING = 30_000;
/** El otro equipo corta a quien no dice nada por un rato. */
const BEAT = 5000;
/** Cuántos pedazos se piden sin esperar al primero: con uno solo, cada viaje sería tiempo perdido. */
const AHEAD = 8;
/** Lo que va llegando se junta en pedazos así de grandes, para que el navegador los pueda sacar de la memoria. */
const HEAP = 8_000_000;
/** Si se corta, cuánto se espera antes de probar de nuevo. */
const WAITS = [300, 1000, 2000, 4000, 6000, 8000];
/** Qué parte de la espera es que el otro lo junte. */
const FIRST = 0.12;

/**
 * `code`: ese código no es. `closed`: allá no tienen la pantalla abierta. `cut`: no se llega, o se cortó. `silent`:
 * contesta otra cosa, porque es una versión de antes. `failed`: allá falta una pista.
 */
export type PassProblem = "code" | "closed" | "cut" | "silent" | "failed";

export class PassError extends Unreached {
  readonly problem: PassProblem;

  constructor(problem: PassProblem) {
    // Si allá falta una pista de esta, las demás se pueden traer igual.
    super(`del otro equipo: ${problem}`, problem !== "failed");
    this.problem = problem;
  }
}

export type Socket = Pick<WebSocket, "send" | "close" | "addEventListener">;

/** Una conexión con el otro equipo. Todo lo que dice se escucha en orden. */
class Call {
  readonly #socket: Socket;
  readonly #heard: string[] = [];
  #wake: () => void = () => {};
  over: PassProblem | null = null;
  readonly #beat: ReturnType<typeof setInterval>;

  constructor(socket: Socket) {
    this.#socket = socket;
    this.#beat = setInterval(() => socket.send("t 0"), BEAT);
    socket.addEventListener("message", ({ data }) => {
      const text = String(data);
      // La hora sirve para la banda. Acá se pregunta solo para que no corte.
      if (text.startsWith("t ")) return;
      this.#heard.push(text);
      this.#wake();
    });
    socket.addEventListener("close", ({ code }) => this.end(code === WRONG_CODE ? "code" : "cut"));
  }

  end(problem: PassProblem) {
    clearInterval(this.#beat);
    this.over ??= problem;
    this.#socket.close();
    this.#wake();
  }

  say(ask: Ask) {
    this.#socket.send(JSON.stringify(ask));
  }

  /** Lo próximo que diga. */
  async next(patience: number, signal: AbortSignal): Promise<string> {
    const until = performance.now() + patience;
    for (;;) {
      signal.throwIfAborted();
      const text = this.#heard.shift();
      if (text !== undefined) return text;
      if (this.over) throw new PassError(this.over);
      const left = until - performance.now();
      if (left <= 0) {
        this.end("cut");
        throw new PassError("silent");
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => this.#wake(), left);
        this.#wake = () => {
          clearTimeout(timer);
          signal.removeEventListener("abort", this.#wake);
          resolve();
        };
        signal.addEventListener("abort", this.#wake);
      });
    }
  }

  /** La próxima respuesta que se entienda. */
  async answer(patience: number, signal: AbortSignal): Promise<Answer> {
    for (;;) {
      const answer = readAnswer(await this.next(patience, signal));
      if (answer?.type === "closed") throw new PassError("closed");
      if (answer) return answer;
    }
  }
}

interface Bringing {
  signal: AbortSignal;
  onProgress: (part: number) => void;
}

/** Lo que ya llegó de un archivo. */
interface Goods {
  of: string;
  size: number;
  pieces: Blob[];
  loose: Uint8Array<ArrayBuffer>[];
  have: number;
}

/** El que trae las canciones: mira qué tiene el otro equipo y pide las que faltan. */
export class Borrower {
  readonly #connect: () => Socket;
  #call: Promise<Call> | null = null;

  constructor(connect: () => Socket) {
    this.#connect = connect;
  }

  close() {
    void this.#call?.then(
      (call) => call.end("cut"),
      () => {
        // No llegó a conectarse.
      },
    );
    this.#call = null;
  }

  async #line(signal: AbortSignal): Promise<Call> {
    const now = await this.#call?.catch(() => null);
    if (now && !now.over) return now;
    signal.throwIfAborted();
    const socket = this.#connect();
    const opening = new Promise<Call>((resolve, reject) => {
      const give = () => {
        socket.close();
        reject(new PassError("cut"));
      };
      const timer = setTimeout(give, REACH);
      socket.addEventListener("open", () => {
        clearTimeout(timer);
        resolve(new Call(socket));
      });
      socket.addEventListener("close", () => {
        clearTimeout(timer);
        reject(new PassError("cut"));
      });
    });
    this.#call = opening;
    return opening;
  }

  /** Lo que tiene el otro equipo. */
  async look(signal: AbortSignal): Promise<Offer> {
    const call = await this.#line(signal);
    call.say({ type: "songs" });
    for (;;) {
      const answer = await call.answer(PATIENCE, signal);
      if (answer.type === "songs") return answer.offer;
      if (answer.type === "failed") throw new PassError("failed");
    }
  }

  /** Trae un archivo. Si se corta, vuelve a entrar y sigue desde donde iba. */
  async bring({ song, setlists, voice }: Take, name: string, options: Bringing): Promise<File> {
    const { signal, onProgress } = options;
    let goods: Goods | null = null;
    for (let tries = 0; ; ) {
      const before = goods?.have ?? 0;
      try {
        const call = await this.#line(signal);
        if (!goods) {
          call.say({ type: "take", song, setlists, voice });
          goods = await this.#ready(call, options);
        }
        await this.#pour(call, goods, options);
        onProgress(1);
        return new File([...goods.pieces, ...goods.loose], name, { type: "application/zip" });
      } catch (error) {
        if (signal.aborted) {
          // Lo que siga llegando de este no es para el próximo.
          this.close();
          signal.throwIfAborted();
        }
        if (!(error instanceof PassError)) throw error;
        const { problem } = error;
        if (problem === "code" || problem === "closed" || problem === "failed") throw error;
        if ((goods?.have ?? 0) > before) tries = 0;
        const wait = WAITS[tries++];
        if (wait === undefined) throw new PassError("cut");
        await pause(wait, signal);
      }
      // Volvieron a abrir la pantalla: el archivo es otro.
      if (goods && goods.have === 0) goods = null;
    }
  }

  async #ready(call: Call, { signal, onProgress }: Bringing): Promise<Goods> {
    for (;;) {
      const answer = await call.answer(MAKING, signal);
      if (answer.type === "making") onProgress(answer.part * FIRST);
      if (answer.type === "failed") throw new PassError("failed");
      if (answer.type === "ready") {
        return { of: answer.of, size: answer.size, pieces: [], loose: [], have: 0 };
      }
    }
  }

  async #pour(call: Call, goods: Goods, { signal, onProgress }: Bringing) {
    let asked = goods.have;
    let heap = goods.loose.reduce((sum, { length }) => sum + length, 0);
    while (goods.have < goods.size) {
      for (; asked < goods.size && asked < goods.have + AHEAD * PIECE; asked += PIECE) {
        call.say({ type: "piece", of: goods.of, at: asked });
      }
      const text = await call.next(PATIENCE, signal);
      const piece = readPiece(text);
      if (!piece) {
        const { type } = readAnswer(text) ?? {};
        if (type === "closed" || type === "failed") throw new PassError(type);
        if (type !== "gone") continue;
        // Ya no lo tiene, y el que arme ahora puede ser distinto: de nuevo desde el principio.
        Object.assign(goods, { pieces: [], loose: [], have: 0 });
        throw new PassError("cut");
      }
      if (piece.of !== goods.of || piece.at !== goods.have) continue;
      const bytes = fromBase64(piece.content);
      if (bytes.length !== Math.min(PIECE, goods.size - goods.have)) throw new PassError("cut");
      goods.loose.push(bytes);
      goods.have += bytes.length;
      heap += bytes.length;
      if (heap >= HEAP) {
        goods.pieces.push(new Blob(goods.loose));
        goods.loose = [];
        heap = 0;
      }
      onProgress(FIRST + (1 - FIRST) * (goods.have / goods.size));
    }
  }
}

const pause = (time: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, time);
    signal.addEventListener("abort", stop, { once: true });
  });
