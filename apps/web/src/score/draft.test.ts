import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Recording } from "../song/recording";
import { laidOut } from "../song/score";
import {
  appended,
  barred,
  begun,
  type Draft,
  draftOf,
  dropped,
  forced,
  invented,
  keepDraft,
  lengthened,
  metered,
  moved,
  named,
  paced,
  paired,
  reopened,
  repeated,
  reworded,
  separated,
  shortened,
  stretched,
  styled,
  tempoOf,
  timesOf,
} from "./draft";

const TEXT = `La orilla
Alguien
Tempo: 72

Intro: G | D

Verso 1
[G]Caminamos por la [D]orilla
[Em]con el sol que va sa[C]liendo

Coro
[C]Y cantamos todos [G]juntos

Verso 2
Las gaviotas van pasando
y se escuchan desde lejos

Coro

Final
[G]`;

/** Si alguno de los cambios tocara lo de antes, falla. */
function frozen<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.freeze(value);
    for (const inside of Object.values(value)) frozen(inside);
  }
  return value;
}

const draft = (text = TEXT) => frozen(begun(text));
const order = ({ score }: Draft) => score.order.map(({ piece }) => score.pieces[piece]?.name);
const place = (one: Draft, name: string) => one.score.pieces.findIndex((own) => own.name === name);
const barsOf = (one: Draft, name: string) =>
  laidOut(one.score)[place(one, name)]?.rows.map(({ bars }) => bars.join("|"));

describe("al empezar", () => {
  it("toma lo que diga la hoja, y toca toda la banda", () => {
    const one = draft();
    expect(one).toMatchObject({ title: "La orilla", credits: "Alguien", timed: true });
    expect(one.score).toMatchObject({ bpm: 72, beatsPerBar: 4, beatUnit: 4, style: "calm" });
    expect(one.score.band).toEqual(expect.arrayContaining(["drums", "bass", "piano"]));
    expect(order(one)).toEqual(["Intro", "Verso 1", "Coro", "Verso 2", "Coro", "Final"]);
  });

  it("si no dice el tempo, se sabe que falta", () => {
    const one = draft("[G]Caminamos por la orilla");
    expect(one).toMatchObject({ title: "", timed: false, styled: false });
    expect(tempoOf(one.score)).toBeGreaterThan(0);
  });

  it("en un compás de seis, el pie va igual de rápido", () => {
    const one = draft("Tempo: 60\nCompás: 6/8\n\nCoro\n[G]Caminamos [D]juntos");
    expect(one.score).toMatchObject({ beatsPerBar: 6, beatUnit: 8, bpm: 90 });
    expect(tempoOf(one.score)).toBe(60);
  });

  it("si pegan otra letra, lo que ya habían elegido queda", () => {
    const before = frozen(styled(paced({ ...draft(), title: "Otra" }, 100), "cumbia"));
    const after = begun("La nueva\n\nCoro\n[A]Todo distinto", before);
    expect(after).toMatchObject({ title: "Otra", credits: "Alguien", styled: true });
    expect(after.score).toMatchObject({ bpm: 100, style: "cumbia" });
    expect(order(after)[0]).toBe("Coro");
    const pink = begun(
      "Coro\n[A]Todo distinto",
      named(before, place(before, "Coro"), "Coro", "pink"),
    );
    expect(pink.score.pieces[place(pink, "Coro")]?.color).toBe("pink");
  });

  it("una que ya se había armado se abre como estaba", () => {
    const { score } = draft();
    const song = { title: "Sin título", credits: "" } as Recording;
    const one = reopened(song, score);
    expect(one).toEqual({ title: "", credits: "", score, timed: true, styled: true });
    // Ya la eligieron: cambiar el tempo no cambia cómo toca la banda.
    expect(paced(one, 150).score.style).toBe("calm");
  });
});

describe("para toda la canción", () => {
  it("la banda toca según el tempo, hasta que eligen cómo", () => {
    const one = draft();
    expect([70, 100, 140].map((tempo) => paced(one, tempo).score.style)).toEqual([
      ...["calm", "steady", "driving"],
    ]);
    expect(paced(styled(one, "calm"), 140).score.style).toBe("calm");
  });

  it("en otro compás el pie va igual, y la cumbia deja de serlo", () => {
    const one = frozen(styled(draft(), "cumbia"));
    const waltz = metered(one, { beatsPerBar: 3, beatUnit: 4 });
    expect(waltz.score).toMatchObject({ beatsPerBar: 3, bpm: 72, style: "calm" });
    const sixes = metered(one, { beatsPerBar: 6, beatUnit: 8 });
    expect([sixes.score.bpm, tempoOf(sixes.score)]).toEqual([108, 72]);
    expect(metered(one, { beatsPerBar: 4, beatUnit: 4 }).score.style).toBe("cumbia");
  });

  it("al elegir el largo de los renglones, vale para todos", () => {
    const one = frozen(paired(draft(), 1, 4));
    expect(barsOf(one, "Verso 1")?.[0]?.split("|")).toHaveLength(4);
    const all = stretched(one, 2);
    expect(barsOf(all, "Verso 1")).toEqual(["G|D", "Em|C"]);
    expect(barsOf(all, "Coro")).toEqual(["C|G"]);
  });
});

describe("el orden", () => {
  it("se mueve, se repite y se saca, sin perder lo escrito", () => {
    const one = draft();
    expect(order(moved(one, 0, 2)).slice(0, 3)).toEqual(["Verso 1", "Coro", "Intro"]);
    expect(moved(one, 9, 0)).toBe(one);
    const twice = repeated(one, 2);
    expect(order(twice).slice(2, 4)).toEqual(["Coro", "Coro"]);
    expect(timesOf(twice.score, place(twice, "Coro"))).toBe(3);
    const without = dropped(dropped(one, 4), 2);
    expect(order(without)).not.toContain("Coro");
    expect(without.score.pieces).toHaveLength(one.score.pieces.length);
  });

  it("la fuerza es de esa vez, no de la parte", () => {
    const one = forced(draft(), 4, 4);
    expect(one.score.order.map(({ strength }) => strength)).toEqual([
      ...[undefined, undefined, undefined, undefined, 4, undefined],
    ]);
    // Al repetirla, la nueva es como cualquiera.
    expect(repeated(one, 4).score.order[5]?.strength).toBeUndefined();
  });

  it("lo que se agrega va antes del final", () => {
    const one = draft();
    const [more, at] = appended(one, place(one, "Verso 1"));
    expect([order(more).slice(-2), at]).toEqual([["Verso 1", "Final"], 5]);
    const [open, last] = appended(dropped(one, 5), 0);
    expect([order(open).at(-1), last]).toEqual(["Intro", 5]);
    expect(appended({ ...one, score: { ...one.score, order: [] } }, 0)[1]).toBe(0);
  });

  it("una parte nueva está vacía, y no hay dos con el mismo nombre", () => {
    const one = draft();
    const [more, at] = invented(one, "Puente");
    expect(order(more)[at]).toBe("Puente");
    expect(more.score.pieces.at(-1)).toEqual({ name: "Puente", rows: [] });
    const [again] = invented(one, "Coro");
    expect(again.score.pieces).toHaveLength(one.score.pieces.length);
    expect(timesOf(again.score, place(one, "Coro"))).toBe(3);
  });
});

describe("cada parte", () => {
  it("una de las veces se puede separar, para cambiarla sola", () => {
    const one = frozen(separated(draft(), 4));
    expect(one.score.pieces).toHaveLength(6);
    const other = barred(one, 5, 0, 0, "Am");
    expect(laidOut(other.score)[5]?.rows[0]?.bars[0]).toBe("Am");
    expect(barsOf(other, "Coro")).toEqual(barsOf(one, "Coro"));
    // La que tenía los acordes prestados se los lleva.
    const second = separated(draft(), 3);
    expect(laidOut(second.score).at(-1)).toMatchObject({ name: "Verso 2", from: null });
    expect(
      laidOut(second.score)
        .at(-1)
        ?.rows.map(({ bars }) => bars),
    ).toEqual(laidOut(second.score)[place(second, "Verso 1")]?.rows.map(({ bars }) => bars));
    expect(separated(draft(), 9).score.pieces).toHaveLength(5);
  });

  it("cambiar un compás de acordes prestados no toca los de la otra", () => {
    const one = draft();
    const verse = place(one, "Verso 2");
    expect(laidOut(one.score)[verse]?.from).toBe(place(one, "Verso 1"));
    const other = barred(one, verse, 0, 1, "Bm");
    expect(laidOut(other.score)[verse]?.from).toBeNull();
    expect(barsOf(other, "Verso 2")?.[0]).toContain("Bm");
    expect(barsOf(other, "Verso 1")).toEqual(barsOf(one, "Verso 1"));
    // El otro renglón queda como sonaba.
    expect(barsOf(other, "Verso 2")?.[1]).toBe(barsOf(one, "Verso 2")?.[1]);
  });

  it("un renglón se alarga y se acorta", () => {
    const one = frozen(stretched(draft(), 2));
    const verse = place(one, "Verso 1");
    const long = frozen(lengthened(one, verse, 0));
    expect(barsOf(long, "Verso 1")).toEqual(["G|D|", "Em|C"]);
    expect(barsOf(shortened(long, verse, 0), "Verso 1")).toEqual(["G|D", "Em|C"]);
    expect(lengthened(one, verse, 9)).toBe(one);
  });

  it("se le cambia el nombre y la letra", () => {
    const one = draft();
    const chorus = place(one, "Coro");
    expect(order(named(one, chorus, "Estribillo"))[2]).toBe("Estribillo");
    const pink = named(one, chorus, "Coro", "pink");
    expect(pink.score.pieces[chorus]?.color).toBe("pink");
    expect(named(pink, chorus, "Coro").score.pieces[chorus]?.color).toBeUndefined();
    expect(invented(one, "Ministración", "lime")[0].score.pieces.at(-1)?.color).toBe("lime");
    const other = reworded(one, chorus, "C        F\nY cantamos todos");
    expect(other.score.pieces[chorus]?.rows).toHaveLength(1);
    expect(barsOf(other, "Coro")?.[0]).toContain("F");
  });
});

describe("lo que quedó sin armar", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    });
  });

  it("vuelve igual, y cada canción tiene el suyo", () => {
    const one = draft();
    keepDraft("a", one);
    expect(draftOf("a")).toEqual(JSON.parse(JSON.stringify(one)));
    expect(draftOf("b")).toBeNull();
    keepDraft("a", null);
    expect([draftOf("a"), store.size]).toEqual([null, 0]);
  });

  it("si no sirve, es como si no hubiera", () => {
    const one = draft();
    const { score } = one;
    for (const odd of [
      ...[7, "hola", [], {}, { ...one, score: null }, { ...one, title: undefined }],
      { ...one, score: { ...score, pieces: [null] } },
      { ...one, score: { ...score, order: [{ piece: 40 }] } },
      { ...one, score: { ...score, bpm: "72" } },
    ]) {
      keepDraft("a", odd as Draft);
      expect(draftOf("a"), JSON.stringify(odd)).toBeNull();
    }
  });
});
