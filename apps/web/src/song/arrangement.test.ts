import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Arrangement,
  arrange,
  arranged,
  keepUnfinished,
  kindOf,
  LONGEST,
  measures,
  type Part,
  recorded,
  recut,
  saveArrangement,
  savedArrangement,
  turn,
  unfinished,
} from "./arrangement";
import { demoSong, lasting, type Section, type Song } from "./demo";

const song = demoSong("full");
const { parts } = recorded(song);
const BEAT = 31_500;
const BAR = BEAT * 4;
const [INTRO, VERSE, CHORUS, ENDING] = [0, 1, 2, 7];
const start = (part: number) => song.sections[part]?.start as number;
const names = (sections: readonly Section[]) => sections.map((section) => section.name);
/** Lo que sabe el motor de cada parte. La última marca no es una parte: dice dónde terminan. */
const entries = ({ timeline }: Song) => timeline.sections.slice(0, -1);
const starts = (song: Song) => entries(song).map((section) => section.start);
const earlies = (song: Song) => entries(song).map((section) => section.early);
const inOrder = (...order: number[]) => arrange(song, { parts, order });
/** Las mismas partes, con el cambio que se pida en una. */
const changed = (index: number, news: Partial<Part>) =>
  parts.map((part, at) => (at === index ? { ...part, ...news } : part));

describe("la canción en otro orden", () => {
  it("armada igual es siempre el mismo objeto: así, la que está sonando no se abre de nuevo", () => {
    const usual = recorded(song);
    const other = { parts, order: [CHORUS, VERSE] };
    expect(arranged(song, usual)).toBe(song);
    expect(arranged(song, other)).toBe(arranged(song, other));
    expect(arranged(song, other)).not.toBe(arranged(song, usual));
    expect(names(arranged(song, other).sections)).toEqual(names(arrange(song, other).sections));
  });

  it("como se grabó es la misma, sin ningún cambio", () => {
    expect(arrange(song, recorded(song))).toBe(song);
    expect(recut(song, parts)).toBe(song);
    expect(inOrder()).toBe(song);
  });

  it("pone las partes una atrás de la otra, con su letra y su duración", () => {
    const moved = inOrder(VERSE, CHORUS, CHORUS, INTRO, ENDING);
    const { sections } = moved;
    expect(names(sections)).toEqual(["Verso 1", "Coro", "Coro", "Intro", "Final"]);
    expect(sections.map(({ start, end }) => [start / BAR, end / BAR])).toEqual([
      [0, 8],
      [8, 16],
      [16, 24],
      [24, 28],
      [28, 30],
    ]);
    expect(sections[1]?.lines).toEqual(song.sections[CHORUS]?.lines);
    expect(starts(moved)).toEqual(sections.map((section) => section.start));
  });

  it("le dice al lector dónde pegar, solo si no estaban seguidas", () => {
    const { timeline } = inOrder(VERSE, CHORUS, CHORUS, INTRO, ENDING);
    expect(timeline.cuts).toEqual([
      { at: 0, from: start(VERSE) },
      { at: 16 * BAR, from: start(CHORUS) },
      { at: 24 * BAR, from: start(INTRO) },
      { at: 28 * BAR, from: start(ENDING) },
    ]);
  });

  it("el pulso sigue parejo, con el primer golpe de cada compás en su lugar", () => {
    const { timeline } = inOrder(CHORUS, INTRO, CHORUS);
    expect(timeline.beats).toEqual(
      Array.from({ length: 80 }, (_, n) => ({ frame: n * BEAT, downbeat: n % 4 === 0 })),
    );
  });

  it("el final grabado suena como es, y terminando en otra parte se apaga en un compás", () => {
    const whole = inOrder(CHORUS, ENDING).timeline;
    expect([whole.length, whole.fadeFrom]).toEqual([11 * BAR, 11 * BAR]);
    const short = inOrder(INTRO, CHORUS).timeline;
    expect([short.length, short.fadeFrom]).toEqual([13 * BAR, 12 * BAR]);
  });

  it("todo cae en cuadros enteros, aunque el tempo no ayude", () => {
    const odd = 44_100 / 1.37;
    const sections = song.sections.map((section, n) => ({
      ...section,
      start: n * odd * 4,
      end: (n + 1) * odd * 4,
      bars: 1,
    }));
    const beats = Array.from({ length: 32 }, (_, n) => ({ frame: n * odd, downbeat: n % 4 === 0 }));
    const uneven = { ...song, sections, timeline: { ...song.timeline, beats } };
    const order = [4, 1, 1, 6, 2];
    const moved = arrange(uneven, { ...recorded(uneven), order });
    const { timeline } = moved;
    const frames = [
      timeline.length,
      timeline.fadeFrom,
      ...timeline.beats.map((beat) => beat.frame),
      ...timeline.cuts.flatMap(({ at, from }) => [at, from]),
      ...moved.sections.flatMap(({ start, end }) => [start, end]),
    ];
    expect(frames.every(Number.isInteger)).toBe(true);
    // Cada parte empieza justo en un golpe fuerte.
    const strong = timeline.beats.filter((beat) => beat.downbeat).map((beat) => beat.frame);
    expect(strong).toEqual(starts(moved));
  });
});

describe("la voz que entra antes del compás", () => {
  const early = changed(CHORUS, { early: 2 });

  it("se pega antes, y las partes no se mueven", () => {
    const { timeline, sections } = arrange(song, { parts: early, order: [INTRO, CHORUS, ENDING] });
    expect(timeline.cuts).toEqual([
      { at: 0, from: 0 },
      { at: 4 * BAR - 2 * BEAT, from: start(CHORUS) - 2 * BEAT },
      { at: 12 * BAR, from: start(ENDING) },
    ]);
    expect(sections.map((section) => section.start / BAR)).toEqual([0, 4, 12]);
  });

  it("si en la grabación ya venían juntas, no hay nada que pegar", () => {
    const together = arrange(song, { parts: early, order: [VERSE, CHORUS] });
    expect(together.timeline.cuts).toEqual([{ at: 0, from: start(VERSE) }]);
    // Pero al saltar ahí en vivo sí hace falta saberlo.
    expect(earlies(together)).toEqual([0, 2 * BEAT]);
    expect(earlies(recut(song, early))).toEqual([0, 0, 2 * BEAT, 0, 0, 0, 0, 0]);
  });

  it("si es la primera de todas, se adelanta sobre la cuenta", () => {
    const first = arrange(song, { parts: early, order: [CHORUS, INTRO] });
    // La canción empieza dos golpes antes que su primer compás.
    expect(first.timeline.cuts).toEqual([
      { at: 0, from: start(CHORUS) - 2 * BEAT },
      { at: 2 * BEAT + 8 * BAR, from: 0 },
    ]);
    expect(earlies(first)).toEqual([2 * BEAT, 0]);
    expect(starts(first)).toEqual([2 * BEAT, 2 * BEAT + 8 * BAR]);
    expect(first.timeline.beats[0]).toEqual({ frame: 2 * BEAT, downbeat: true });
    expect(lasting(first)).toBeCloseTo((12 * BAR) / 44_100, 6);
  });

  it("la última parte termina en su compás, no cuando se apaga la grabación", () => {
    const { timeline } = song;
    expect(timeline.sections.at(-1)).toEqual({ start: 50 * BAR, early: 0 });
    expect(timeline.length).toBeGreaterThan(50 * BAR);
    const moved = arrange(song, { parts: early, order: [INTRO, ENDING] });
    expect(moved.timeline.sections.at(-1)).toEqual({ start: 6 * BAR, early: 0 });
    expect(recut(song, early).timeline.sections.at(-1)).toEqual({ start: 50 * BAR, early: 0 });
  });

  it("no tapa entera la parte de antes", () => {
    const short = [
      { bar: 0, name: "Intro", kind: "intro", early: 0 },
      { bar: 1, name: "Verso", kind: "verse", early: 4 },
      { bar: 2, name: "Coro", kind: "chorus", early: 4 },
    ] as const;
    const moved = arrange(song, { parts: short, order: [0, 2, 1, 2, 2] });
    expect(earlies(moved)).toEqual([0, 0, BAR, 0, BAR]);
    expect(moved.timeline.cuts).toEqual([
      { at: 0, from: 0 },
      { at: BAR, from: 2 * BAR },
      // Después de una larga sí hay lugar.
      { at: 48 * BAR, from: 0 },
      { at: 97 * BAR, from: BAR },
    ]);
  });
});

describe("cortar la grabación en otras partes", () => {
  it("cada compás sabe cuándo suena y qué tiene", () => {
    const all = measures(song);
    expect(all).toHaveLength(50);
    expect(all.map(({ start, end }) => [start, end])).toEqual(
      all.map((_, bar) => [bar * BAR, (bar + 1) * BAR]),
    );
    expect(all.flatMap((measure) => measure.wave)).toEqual(
      song.sections.flatMap((section) => section.wave),
    );
    expect(all[4]?.lines).toEqual([song.sections[VERSE]?.lines[0]?.text]);
    expect(all[5]?.lines).toEqual([]);
  });

  it("no se pierde ni se repite nada", () => {
    const bars = [0, 2, 9, 10, 33];
    const own = bars.map((bar) => ({ bar, name: "Parte", kind: "verse", early: 0 }) as const);
    const other = recut(song, own);
    const { sections } = other;
    expect(sections.map((section) => section.bars)).toEqual([2, 7, 1, 23, 17]);
    expect(starts(other)).toEqual(bars.map((bar) => bar * BAR));
    expect(other.timeline.length).toBe(song.timeline.length);
    for (const field of ["chords", "wave"] as const) {
      expect(sections.flatMap((section) => section[field] as readonly unknown[])).toEqual(
        song.sections.flatMap((section) => section[field] as readonly unknown[]),
      );
    }
    const placed = (list: readonly Section[]) =>
      list.flatMap(({ lines, start }) => lines.map(({ text, bar }) => [text, start / BAR + bar]));
    expect(placed(sections)).toEqual(placed(song.sections));
  });

  it("las partes nuevas se pueden ordenar igual que las grabadas", () => {
    const halves = [
      ...parts.slice(0, 3),
      { bar: 16, name: "Coro B", kind: "chorus", early: 0 } as const,
      ...parts.slice(3),
    ];
    const { sections, timeline } = arrange(song, { parts: halves, order: [3, 3, 8] });
    expect(names(sections)).toEqual(["Coro B", "Coro B", "Final"]);
    expect(timeline.cuts).toEqual([
      { at: 0, from: 16 * BAR },
      { at: 4 * BAR, from: 16 * BAR },
      { at: 8 * BAR, from: start(ENDING) },
    ]);
  });

  it("el nombre dice el color", () => {
    const kinds = {
      "Verso 3": "verse",
      Estribillo: "chorus",
      "coro final": "chorus",
      "Pre-coro": "prechorus",
      precoro: "prechorus",
      Puente: "bridge",
      Intro: "intro",
      Final: "ending",
      Tag: "ending",
      Coda: "ending",
      Refrán: "chorus",
      "2do verso": "verse",
      "Último coro": "chorus",
      "Coro 2 y final": "chorus",
      "Intro del puente": "intro",
      Espontáneo: "interlude",
      Finalmente: "interlude",
    };
    for (const [name, kind] of Object.entries(kinds))
      expect([name, kindOf(name)]).toEqual([name, kind]);
  });

  it("el nombre de cada parte grabada ya da su color", () => {
    for (const { name, kind } of parts) expect([name, kindOf(name)]).toEqual([name, kind]);
  });
});

describe("la misma parte varias veces seguidas", () => {
  it("se sabe cuál es y cuántas son", () => {
    const { sections } = inOrder(INTRO, CHORUS, CHORUS, CHORUS, VERSE, CHORUS);
    expect(sections.map((_, index) => turn(sections, index))).toEqual([
      null,
      [1, 3],
      [2, 3],
      [3, 3],
      null,
      null,
    ]);
  });
});

describe("lo guardado", () => {
  const store = new Map<string, string>();
  const key = `arreglo ${song.title}`;
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", {
      getItem: (name: string) => store.get(name) ?? null,
      setItem: (name: string, value: string) => store.set(name, value),
      removeItem: (name: string) => store.delete(name),
    });
  });

  it("vuelve igual, y es de cada canción", () => {
    const renamed = changed(VERSE, { name: "Estrofa", early: 1 });
    const own: Arrangement = { parts: renamed, order: [1, "pad", 2, 2, "click", "both"] };
    expect(saveArrangement(song, own)).toBe(true);
    expect(savedArrangement(song)).toEqual(own);
    const other = { ...song, id: "Otra" };
    expect(savedArrangement(other)).toEqual(recorded(other));
    saveArrangement(song, recorded(song));
    expect(store.has(key)).toBe(false);
  });

  it("avisa si el equipo no pudo guardarlo", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("lleno", "QuotaExceededError");
      },
      removeItem: () => {},
    });
    expect(saveArrangement(song, { parts, order: [2, 1] })).toBe(false);
  });

  it("lo que quedó a medias vuelve, sin pisar lo guardado", () => {
    const [done, half] = [
      { parts, order: [0, 1, 2] },
      { parts, order: [2, 1] },
    ];
    expect(unfinished(song)).toBeNull();
    saveArrangement(song, done);
    // El borrador trae además qué estaba elegido: eso no se guarda.
    keepUnfinished(song, { ...half, chosen: 1, bar: 20 } as Arrangement);
    expect(unfinished(song)).toEqual(half);
    expect(savedArrangement(song)).toEqual(done);
    expect(unfinished({ ...song, id: "Otra" })).toBeNull();
    keepUnfinished(song, null);
    expect(unfinished(song)).toBeNull();
  });

  it("si no sirve, es como se grabó", () => {
    const good: Arrangement = { parts, order: [0, 1] };
    const broken: unknown[] = [
      7,
      [],
      {},
      { ...good, order: [] },
      { ...good, order: [0, 99] },
      { ...good, order: [1.5] },
      { ...good, order: ["1"] },
      { ...good, order: [0, "bongó"] },
      { ...good, order: Array(LONGEST + 1).fill(1) },
      { ...good, parts: [] },
      { ...good, parts: parts.slice(1) },
      { ...good, parts: [null, null] },
      { ...good, parts: [...parts].reverse() },
      { ...good, parts: changed(3, { bar: 50 }) },
      { ...good, parts: changed(3, { bar: 2 }) },
      { ...good, parts: changed(3, { name: "" }) },
      { ...good, parts: changed(3, { name: "x".repeat(99) }) },
      { ...good, parts: changed(3, { early: 9 }) },
      { ...good, parts: changed(3, { early: -1 }) },
    ];
    for (const saved of broken) {
      store.set(key, JSON.stringify(saved));
      expect(savedArrangement(song), JSON.stringify(saved)).toEqual(recorded(song));
    }
    store.set(key, "no es json");
    expect(savedArrangement(song)).toEqual(recorded(song));
    store.set(key, JSON.stringify(good));
    expect(savedArrangement(song)).toEqual(good);
  });
});
