import { describe, expect, it, vi } from "vitest";
import type { Recording } from "../song/recording";
import type { Setlist } from "../song/setlist";
import { Borrower, type Socket } from "./borrower";
import { Lender } from "./lender";
import {
  type Offer,
  offerOf,
  PIECE,
  pieceText,
  readAnswer,
  readAsk,
  readPiece,
  setlistsFor,
  songsFor,
  type Take,
  takes,
} from "./pass";

const recording = (id: string, changes: Partial<Recording> = {}) =>
  ({ id, title: id.toUpperCase(), credits: "", tracks: [], ...changes }) as unknown as Recording;
const setlist = (id: string, date: string, ...songs: string[]): Setlist => ({
  ...{ id, added: 1, name: "", date },
  entries: songs.map((song) => ({ id: `en-${song}`, song, title: song })) as never,
});
const offer = (songs: readonly Recording[], lists: readonly Setlist[] = [], voice = false) =>
  offerOf(
    songs.map((recording) => ({ recording, own: {}, size: 1000 })),
    lists,
    voice ? [{ id: "coro", samples: "AAAA" }] : [],
  );
const ids = (all: readonly { id: string; standing: string }[]) =>
  all.map(({ id, standing }) => `${id} ${standing}`);
const EMPTY = offer([]);

describe("qué falta en este equipo", () => {
  it("lo que no está y lo que es distinto, y nada de lo que es igual", () => {
    const theirs = offer([recording("una"), recording("dos", { key: "D" }), recording("tres")]);
    const here = offer([recording("una"), recording("dos", { key: "E" }), recording("otra")]);
    expect(ids(songsFor(theirs, here, []))).toEqual(["dos changed", "tres new"]);
    expect(songsFor(theirs, theirs, [])).toEqual([]);
  });

  it("cómo se llaman sus archivos en cada equipo no cuenta", () => {
    const track = { id: "0", name: "Bajo", kind: "bass", on: true, damaged: false };
    const [one, other] = ["a-0.flac", "a-7.flac"].map((file) =>
      offer([recording("una", { tracks: [{ ...track, file }] } as never)]),
    ) as [Offer, Offer];
    expect(songsFor(one, other, [])).toEqual([]);
  });

  it("los repertorios de hoy en adelante y los que no tienen fecha", () => {
    const lists = [
      ...[setlist("ayer", "2026-12-26"), setlist("hoy", "2026-12-27")],
      ...[setlist("luego", "2027-01-03"), setlist("suelto", "")],
    ];
    const names = setlistsFor(offer([], lists), EMPTY, "2026-12-27").map(({ id }) => id);
    expect(names).toEqual(["hoy", "luego", "suelto"]);
  });

  it("si en el repertorio una canción va en otro orden, se la trae aunque acá ya esté", () => {
    const sunday = setlist("domingo", "", "una", "dos");
    const others = [{ id: "corto", name: "Corto", order: [1], setlist: "domingo" }];
    const theirs = offer([recording("una", { others } as never), recording("dos")], [sunday]);
    const here = offer([recording("una"), recording("dos")]);
    const [wanted] = setlistsFor(theirs, here, "2026-12-27");
    expect(wanted?.standing).toBe("new");
    // Sin ese repertorio, son las mismas.
    expect(songsFor(theirs, here, [])).toEqual([]);
    expect(ids(songsFor(theirs, here, theirs.setlists))).toEqual(["una changed"]);
    // Si después cambian solo ese orden, el repertorio también figura como distinto.
    const later = offer(
      [recording("una", { others: [{ ...others[0], order: [2] }] } as never), recording("dos")],
      [sunday],
    );
    expect(ids(setlistsFor(later, theirs, "2026-12-27"))).toEqual(["domingo changed"]);
    expect(setlistsFor(theirs, theirs, "2026-12-27")).toEqual([]);
  });

  it("va una canción por archivo, y la voz guía una sola vez", () => {
    const { songs, setlists } = offer([recording("una"), recording("dos")], [setlist("d", "")]);
    expect(takes(songs, setlists, true)).toMatchObject([
      { song: "una", setlists: ["d"], voice: true, size: 1000 },
      { song: "dos", setlists: ["d"], voice: false },
    ]);
    expect(takes([], setlists, false)).toMatchObject([{ song: null, setlists: ["d"] }]);
    expect(takes([], [], true)).toMatchObject([{ song: null, voice: true, title: "La voz guía" }]);
    expect(takes([], [], false)).toEqual([]);
  });
});

describe("lo que viaja", () => {
  it("se entiende del otro lado", () => {
    const ask = { type: "take", song: "abc", setlists: ["d"], voice: true };
    expect(readAsk(JSON.stringify(ask))).toEqual(ask);
    expect(readAsk('{"type":"songs"}')).toEqual({ type: "songs" });
    const all = offer([recording("una")], [setlist("d", "2026-12-27", "una")], true);
    const answer = { type: "songs", offer: all };
    expect(readAnswer(JSON.stringify(answer))).toEqual(answer);
    expect(readPiece(pieceText("7-1", PIECE, "AAAA"))).toEqual({
      ...{ of: "7-1", at: PIECE, content: "AAAA" },
    });
  });

  it("lo de la banda no es para esto, y lo que no se entiende no se hace", () => {
    for (const odd of [
      ...['{"type":"hello","token":"x"}', '{"type":"mixing"}', "", "hola"],
      ...['{"type":"take","song":"../x","setlists":[],"voice":false}', '{"type":"take"}'],
      ...['{"type":"piece","of":"1","at":-1}', '{"type":"piece","of":"a b","at":0}'],
      '{"type":"songs"',
    ]) {
      expect(readAsk(odd), odd).toBeNull();
    }
    for (const odd of [
      ...["null", "[]", "{", '{"type":"you","may":true}', '{"type":"ready","of":"1","size":0}'],
      '{"type":"songs","offer":{"songs":[{"id":"../../x"}],"setlists":[],"voice":""}}',
    ]) {
      expect(readAnswer(odd), odd).toBeNull();
    }
    expect(readPiece("p sin")).toBeNull();
  });
});

/** Dos equipos unidos sin red. `cut` corta la conexión, como si se fuera el wifi. */
function pair(content: Uint8Array<ArrayBuffer>, how: { make?: () => Promise<File> } = {}) {
  const make = vi.fn(how.make ?? (async () => new File([content], "una.zip")));
  let lender: Lender | null = new Lender(
    async () => offer([recording("una"), recording("dos")]),
    async (_: Take, onProgress) => {
      onProgress(0.5);
      return make();
    },
  );
  let [who, asked] = [0, 0];
  let last: (code: number) => void = () => {};
  const refuse = { code: 0, after: Number.POSITIVE_INFINITY };
  const connect = (): Socket => {
    const id = ++who;
    const listeners = new Map<string, ((event: never) => void)[]>();
    const tell = (name: string, event: object = {}) => {
      for (const one of listeners.get(name) ?? []) one(event as never);
    };
    let open = true;
    const close = (code: number) => {
      if (!open) return;
      open = false;
      lender?.left(id);
      queueMicrotask(() => tell("close", { code }));
    };
    last = close;
    queueMicrotask(() => tell("open"));
    return {
      addEventListener: (name: string, listener: never) =>
        listeners.set(name, [...(listeners.get(name) ?? []), listener]),
      close: () => close(1000),
      send(message: string) {
        const ask = readAsk(message);
        if (!ask || !open) return;
        if (refuse.code) return void setTimeout(close, 5, refuse.code);
        if (ask.type === "piece" && ++asked > refuse.after) {
          refuse.after = Number.POSITIVE_INFINITY;
          return close(1006);
        }
        const send = (data: string) => setTimeout(() => open && tell("message", { data }));
        if (lender) lender.asked(id, ask, send);
        else send('{"type":"closed"}');
      },
    } as unknown as Socket;
  };
  return {
    borrower: new Borrower(connect),
    make,
    refuse,
    cut: () => last(1006),
    lender: () => lender,
    leave: () => {
      lender = null;
    },
    calls: () => who,
  };
}

const TAKE: Take = { song: "una", setlists: [], voice: false };
const idle = () => new AbortController().signal;
const some = (size: number) => Uint8Array.from({ length: size }, (_, at) => (at * 7 + 3) % 251);

describe("de un equipo al otro", () => {
  it("llega entera, igual a la de allá, y el otro ve cómo va", async () => {
    const content = some(PIECE * 20 + 77);
    const { borrower, lender, make } = pair(content);
    const parts: number[] = [];
    const signal = idle();
    expect((await borrower.look(signal)).songs.map(({ title }) => title)).toEqual(["UNA", "DOS"]);
    const file = await borrower.bring(TAKE, "Una.zip", {
      signal,
      onProgress: (part) => parts.push(part),
    });
    expect(file.name).toBe("Una.zip");
    expect(Buffer.from(await file.arrayBuffer()).equals(Buffer.from(content))).toBe(true);
    expect(parts.at(-1)).toBe(1);
    expect(parts).toEqual(parts.toSorted((one, other) => one - other));
    expect(lender()?.takers()).toEqual([{ id: 1, title: "", part: 0, done: ["UNA"] }]);
    // El mismo archivo sirve para otro equipo.
    await borrower.bring(TAKE, "Una.zip", { signal, onProgress() {} });
    expect(make).toHaveBeenCalledTimes(1);
    borrower.close();
  });

  it("si se corta el wifi, vuelve a entrar y sigue desde donde iba", async () => {
    const content = some(PIECE * 30);
    const { borrower, refuse, calls, make } = pair(content);
    refuse.after = 14;
    let least = 1;
    let most = 0;
    const file = await borrower.bring(TAKE, "Una.zip", {
      signal: idle(),
      onProgress: (part) => {
        if (calls() === 2) least = Math.min(least, part);
        else most = part;
      },
    });
    expect(calls()).toBe(2);
    expect(Buffer.from(await file.arrayBuffer()).equals(Buffer.from(content))).toBe(true);
    expect(least).toBeGreaterThan(most);
    expect(make).toHaveBeenCalledTimes(1);
    borrower.close();
  });

  it("con otro código, o si allá no la están dando, se dice qué pasa", async () => {
    const wrong = pair(some(10));
    wrong.refuse.code = 4001;
    await expect(wrong.borrower.look(idle())).rejects.toMatchObject({ problem: "code" });
    const closed = pair(some(10));
    closed.leave();
    await expect(closed.borrower.look(idle())).rejects.toMatchObject({ problem: "closed" });
    const options = { signal: idle(), onProgress() {} };
    await expect(closed.borrower.bring(TAKE, "x", options)).rejects.toMatchObject({
      problem: "closed",
    });
  });

  it("si allá le falta una pista, esa no se trae y las demás sí", async () => {
    let broken = true;
    const { borrower } = pair(some(10), {
      make: async () => {
        if (broken) throw new Error("falta una pista");
        return new File([some(10)], "una.zip");
      },
    });
    const options = { signal: idle(), onProgress() {} };
    const failed = borrower.bring(TAKE, "x", options);
    await expect(failed).rejects.toMatchObject({ problem: "failed", ends: false });
    broken = false;
    expect((await borrower.bring(TAKE, "x", options)).size).toBe(10);
    borrower.close();
  });

  it("al cancelar no queda nada andando, y la próxima empieza limpia", async () => {
    const content = some(PIECE * 40);
    const { borrower, lender } = pair(content);
    const leaving = new AbortController();
    const bringing = borrower.bring(TAKE, "x", {
      signal: leaving.signal,
      onProgress: (part) => part > 0.3 && leaving.abort(new Error("no")),
    });
    await expect(bringing).rejects.toThrow("no");
    expect(lender()?.takers()).toMatchObject([{ id: 1, title: "" }]);
    const file = await borrower.bring(TAKE, "x", { signal: idle(), onProgress() {} });
    expect(Buffer.from(await file.arrayBuffer()).equals(Buffer.from(content))).toBe(true);
    borrower.close();
  });
});
