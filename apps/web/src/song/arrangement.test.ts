import { describe, expect, it } from "vitest";
import {
  arrange,
  arranged,
  kindOf,
  lengthOf,
  measures,
  type Part,
  recorded,
  recut,
  turn,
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

describe("lo que cambia solo en una parte", () => {
  const piano = song.stems.findIndex(({ id }) => id === "piano");
  const scene = { tracks: { piano: 0 }, pad: true };
  const built = arrange(song, { parts, order: [VERSE, { part: CHORUS, scene }, "pad", CHORUS] });
  const gains = built.timeline.sections.map((section) => section.gains?.[piano]);

  it("lo sabe la parte, y el motor recibe cuánto se oye cada pista", () => {
    expect(built.sections.map((section) => section.scene)).toEqual([
      ...[undefined, scene],
      ...[undefined, undefined],
    ]);
    expect(gains.slice(0, 2)).toEqual([undefined, 0]);
    const own = built.timeline.sections[1]?.gains ?? [];
    expect(own).toHaveLength(song.stems.length);
    expect(own.filter((gain) => gain !== 1)).toEqual([0]);
  });

  it("lo que queda sonando de esa sigue como venía, y la que sigue es como en la mezcla", () => {
    // El pad y su cola, el coro, y lo que queda después del último.
    expect(gains.slice(2)).toEqual([0, undefined, undefined]);
    const last = arrange(song, { parts, order: [VERSE, { part: CHORUS, scene }] });
    expect(last.timeline.sections.at(-1)?.gains?.[piano]).toBe(0);
  });

  it("no cambia nada más: ni la duración, ni los cortes, ni la letra", () => {
    const plain = arrange(song, { parts, order: [VERSE, CHORUS, "pad", CHORUS] });
    const bare = (one: Song) => ({
      ...one.timeline,
      sections: one.timeline.sections.map(({ gains: _, ...entry }) => entry),
    });
    expect(bare(built)).toEqual(bare(plain));
    expect(built.sections.map(({ scene: _, ...section }) => section)).toEqual(plain.sections);
  });

  it("si es solo el pad, las pistas ni se enteran", () => {
    const only = arrange(song, { parts, order: [{ part: VERSE, scene: { pad: false } }] });
    expect(only.sections[0]?.scene).toEqual({ pad: false });
    expect(only.timeline.sections.every((section) => section.gains === undefined)).toBe(true);
  });

  it("y cómo la anuncia la voz guía: lo sabe el motor, que es el que la dice", () => {
    const silent = { part: CHORUS, scene: { guide: "nothing" as const } };
    const built = arrange(song, { parts, order: [VERSE, silent, CHORUS] });
    expect(built.timeline.sections.map(({ tell }) => tell)).toEqual([
      ...[undefined, "nothing"],
      ...[undefined, undefined],
    ]);
  });

  it("y con una pista que ya no está, tampoco", () => {
    const gone = { tracks: { "otra cosa": 0 } };
    const only = arrange(song, { parts, order: [{ part: VERSE, scene: gone }] });
    expect(only.timeline.sections.every((section) => section.gains === undefined)).toBe(true);
  });
});

describe("lo que cambia después de empezar, o de a poco", () => {
  const scene = { tracks: { piano: 0 }, from: 2, over: 4 };
  const timed = (news: object) =>
    arrange(song, { parts, order: [VERSE, { part: CHORUS, scene: { ...scene, ...news } }] })
      .timeline.sections[1];

  it("el motor recibe desde qué cuadro y cuánto tarda", () => {
    expect(timed({})).toMatchObject({ late: 2 * BAR, over: 4 * BAR });
    expect(timed({ from: undefined })).toMatchObject({ over: 4 * BAR });
    expect(timed({ from: undefined })).not.toHaveProperty("late");
    expect(timed({ over: undefined })).not.toHaveProperty("over");
  });

  it("si la parte es más corta que eso, llega antes de que termine", () => {
    expect(timed({ from: 6 })).toMatchObject({ late: 6 * BAR, over: 2 * BAR });
    expect(timed({ from: 40, over: 8 })).toMatchObject({ late: 7 * BAR, over: BAR });
  });

  it("también al volver a como está la mezcla", () => {
    const back = arrange(song, { parts, order: [VERSE, { part: CHORUS, scene: { over: 2 } }] });
    expect(back.timeline.sections[1]).toMatchObject({ over: 2 * BAR });
    expect(back.timeline.sections[1]).not.toHaveProperty("gains");
  });
});

describe("una parte que termina antes", () => {
  const short = (part: number, less: number) => ({ part, less });
  const built = arrange(song, { parts, order: [short(VERSE, 3), CHORUS, short(ENDING, 2)] });
  const [verse, chorus] = built.sections as [Section, Section];

  it("la que sigue empieza en ese golpe, que ahora es el primero de un compás", () => {
    expect([verse.start, verse.end]).toEqual([0, 8 * BAR - 3 * BEAT]);
    expect(chorus.start).toBe(verse.end);
    expect(chorus.end - chorus.start).toBe(8 * BAR);
    const near = built.timeline.beats.filter(({ frame }) => frame >= 7 * BAR).slice(0, 5);
    expect(near.map(({ frame, downbeat }) => [(frame - 7 * BAR) / BEAT, downbeat])).toEqual([
      [0, true],
      [1, true],
      ...[2, 3, 4].map((beat) => [beat, false]),
    ]);
  });

  it("y suena desde su comienzo, no lo que quedaba de la anterior", () => {
    const { cuts } = built.timeline;
    expect(cuts.map(({ at }) => at)).toEqual([0, chorus.start, built.sections[2]?.start]);
    const base = song.timeline.cuts[0]?.from ?? 0;
    expect(cuts[1]?.from).toBe(base + start(CHORUS));
    // A una voz que venga con la canción no hay que creerle lo que anuncia.
    expect(built.timeline.sections[0]?.turns).toBe(true);
  });

  it("su letra, sus acordes y su dibujo son los de lo que se toca", () => {
    const half = arrange(song, { parts, order: [short(VERSE, 18)] }).sections[0] as Section;
    const own = song.sections[VERSE] as Section;
    expect(half.bars).toBe(4);
    expect(half.lines).toEqual(own.lines.filter(({ bar }) => bar < 4));
    expect(half.chords).toEqual(own.chords.slice(0, 4));
    expect(half.wave).toEqual(own.wave.slice(0, Math.ceil((own.wave.length * 14) / 32)));
  });

  it("un compás entero le queda siempre", () => {
    const own = song.sections[VERSE] as Section;
    expect(lengthOf(song, own)).toEqual({ bars: 8, beats: 0, most: 28 });
    expect(lengthOf(song, own, 1)).toEqual({ bars: 7, beats: 3, most: 28 });
    expect(lengthOf(song, own, 4)).toEqual({ bars: 7, beats: 0, most: 28 });
    expect(lengthOf(song, own, 99)).toEqual({ bars: 1, beats: 0, most: 28 });
    const least = arrange(song, { parts, order: [short(VERSE, 99), CHORUS] });
    expect(least.sections[0]?.end).toBe(BAR);
  });

  it("si es la última, se va apagando en un compás", () => {
    const { length, fadeFrom } = built.timeline;
    const end = built.sections[2]?.end as number;
    expect([fadeFrom, length]).toEqual([end, end + BAR]);
  });

  it("si después viene una sin final, se apaga desde ahí", () => {
    const held = arrange(song, { parts, order: [short(ENDING, 2), "pad", VERSE] });
    const end = held.sections[0]?.end as number;
    expect(held.sections[1]?.start).toBe(end);
    expect(held.timeline.fades).toEqual([{ from: end, to: end + BAR }]);
  });

  it("el cambio que tarda llega antes de que termine", () => {
    const both = { part: VERSE, less: 14, scene: { tracks: { piano: 0 }, from: 2, over: 8 } };
    const [first] = arrange(song, { parts, order: [both, CHORUS] }).timeline.sections;
    expect(first).toMatchObject({ late: 2 * BAR, over: 18 * BEAT - 2 * BAR });
  });
});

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

describe("lo que viene después de cada parte", () => {
  const turns = (song: Song) => entries(song).map((section) => section.turns ?? false);

  it("si no es lo que venía en la grabación, se sabe", () => {
    expect(turns(inOrder(INTRO, VERSE, VERSE, CHORUS))).toEqual([false, true, false, true]);
    // Desde el medio hasta el final de la grabación, todo viene como se grabó.
    const rest = parts.map((_, part) => part).slice(CHORUS);
    expect(turns(inOrder(...rest))).toEqual(rest.map(() => false));
    expect(turns(inOrder(...rest, INTRO)).slice(-2)).toEqual([true, true]);
  });

  it("como se grabó no cambia nada, aunque la hayan cortado distinto", () => {
    expect(turns(song)).not.toContain(true);
    expect(turns(recut(song, changed(CHORUS, { name: "Estribillo" })))).not.toContain(true);
  });

  it("si la terminaron antes, después de la última ya no viene lo grabado", () => {
    const { timeline } = song;
    const sections = [{ start: 0, early: 0, turns: true }, ...timeline.sections.slice(-1)];
    const short = { ...song, timeline: { ...timeline, sections } };
    const cut = recut(short, changed(CHORUS, { name: "Estribillo" }));
    expect(turns(cut)).toEqual(parts.map((_, part) => part === ENDING));
    const last = { parts: changed(CHORUS, { name: "Estribillo" }), order: [CHORUS, ENDING] };
    expect(turns(arrange(short, last))).toEqual([true, true]);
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

  it("en un medley, el nombre de la canción no cambia el color", () => {
    expect(kindOf("Parte 3 · Himno final")).toBe("interlude");
    expect(kindOf("Coro · Verso de amor")).toBe("chorus");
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
