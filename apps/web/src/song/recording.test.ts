import { describe, expect, it } from "vitest";
import { arrange, recorded } from "./arrangement";
import { savedArrangements } from "./arrangements";
import { bars, scaled, type Tempo, trim, turned } from "./grid";
import {
  arrangementsOf,
  bandOf,
  drawing,
  levelsByBar,
  named,
  POINTS,
  pack,
  playing,
  type Recording,
  rearranged,
  renamed,
  repainted,
  retimed,
  retracked,
  soundOf,
  spanOf,
  startOf,
  type Track,
  toSong,
  understood,
  unpack,
  WAVE,
} from "./recording";

const RATE = 48_000;
/** Dos segundos por compás. Los archivos traen dos de cuenta antes de la banda. */
const tempo: Tempo = { start: 0.5, bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: 12 };

const track = (id: string, kind: string, on = true): Track => ({
  id,
  kind,
  on,
  file: `${id}.flac`,
  name: id,
  damaged: false,
});
const tracks = [track("click", "click", false), track("bombo", "drums"), track("piano", "keys")];

/** Un dibujo que suena en esos tramos, en segundos. */
const outline = (seconds: number, ...pieces: [from: number, to: number, level: number][]) =>
  pack(
    Float32Array.from({ length: seconds * POINTS }, (_, point) => {
      const time = (point + 0.5) / POINTS;
      return pieces.find(([from, to]) => time >= from && time < to)?.[2] ?? 0;
    }),
  );
const outlines = [
  outline(30, [0.5, 24.5, 0.5]),
  outline(30, [8.5, 20.5, 0.4]),
  // Entra un golpe antes, y el último acorde se va apagando.
  outline(30, [4, 20.4, 0.1], [20.4, 22, 0.0003]),
];

const recording = (news: Partial<Recording> = {}): Recording => {
  const sound = soundOf(tracks, outlines);
  const span = trim([tempo], sound.start, sound.end);
  return {
    id: "abc",
    added: 0,
    title: "Prueba",
    credits: "",
    key: "D",
    otherKey: null,
    sampleRate: RATE,
    sound,
    tracks,
    left: [],
    tempo: [tempo],
    tempoSource: "click",
    ...span,
    parts: [
      { bar: 0, name: "Verso", kind: "verse", early: 0 },
      { bar: 4, name: "Coro", kind: "chorus", early: 1 },
    ],
    partsSource: "hand",
    order: null,
    lines: [
      { text: "uno", bar: 1 },
      { text: "dos", bar: 4 },
    ],
    chords: ["D"],
    wave: drawing(tracks, outlines, [tempo], span),
    spoken: [],
    ...news,
  };
};

describe("una canción cargada", () => {
  it("empieza donde entra la banda, no donde empiezan los archivos", () => {
    const own = recording();
    expect(own.sound).toEqual({ start: 4, end: 20.5, fades: 22 });
    expect([own.first, own.bars, own.pickup]).toEqual([2, 8, 1]);

    const song = toSong(own);
    // Se la oye desde un golpe antes del primer compás, que en los archivos está a los 4 segundos.
    expect(song.timeline.cuts).toEqual([{ at: 0, from: 4 * RATE }]);
    expect(song.timeline.beats[0]).toEqual({ frame: 0, downbeat: false });
    expect(song.timeline.beats[1]).toEqual({ frame: RATE / 2, downbeat: true });
    expect(song.timeline.beats).toHaveLength(1 + 8 * 4);
    expect(song.sections.map(({ start, end, bars }) => [start, end, bars])).toEqual([
      [0.5 * RATE, 8.5 * RATE, 4],
      [8.5 * RATE, 16.5 * RATE, 4],
    ]);
    expect(song.timeline.sections).toEqual([
      { start: 0.5 * RATE, early: 0.5 * RATE },
      { start: 8.5 * RATE, early: 0.5 * RATE },
      { start: 16.5 * RATE, early: 0 },
    ]);
    // El último acorde se deja apagar.
    expect(song.timeline.length).toBe((22 - 4) * RATE);
    expect(song.stems.map((stem) => stem.id)).toEqual(["bombo", "piano"]);
    expect(song.sections.map(({ lines }) => lines)).toEqual([
      [{ text: "uno", bar: 1 }],
      [{ text: "dos", bar: 0 }],
    ]);
    expect(song.sections[0]?.chords).toEqual(["D", "", "", ""]);
    expect(song.sections.flatMap(({ wave }) => wave)).toHaveLength(8 * WAVE);
    expect(savedArrangements(song)).toEqual({ ...recorded(song), others: [] });
  });

  it("al cambiar el orden saca cada parte del lugar justo de los archivos", () => {
    const song = toSong(recording());
    const { parts } = recorded(song);
    const { timeline, sections } = arrange(song, { parts, order: [1, 0] });
    // El coro está a los 12,5 segundos, y entra un golpe antes.
    expect(timeline.cuts).toEqual([
      { at: 0, from: 12 * RATE },
      { at: 8 * RATE, from: 4 * RATE },
    ]);
    expect(sections.map(({ name, start }) => [name, start])).toEqual([
      ["Coro", 0.5 * RATE],
      ["Verso", 8.5 * RATE],
    ]);
  });

  it("puede empezar antes que los archivos", () => {
    // La primera nota cae en el segundo golpe de un compás que no se grabó entero.
    const late = { ...tempo, start: 1.5 };
    const own = recording({ tempo: [late], first: -1, pickup: 0 });
    expect(toSong(own).timeline.cuts).toEqual([{ at: 0, from: -0.5 * RATE }]);
  });

  it("la grabación original no cuenta como la banda, salvo que sea lo único que hay", () => {
    const [whole, click] = [track("mezcla", "reference"), track("click", "click", false)];
    const outlines = [outline(30, [0.5, 28, 0.5]), outline(30, [2, 24, 0.3])];
    const span = { first: 0, bars: 12, pickup: 0 };
    expect(bandOf([whole, click])(whole)).toBe(true);
    expect(soundOf([click, whole], outlines).start).toBe(2);
    expect(levelsByBar([click, whole], outlines, [tempo], span)).toHaveLength(1);

    const both = [whole, track("piano", "keys")];
    expect(both.map(bandOf(both))).toEqual([false, true]);
    expect(soundOf(both, outlines).start).toBe(2);
    expect(drawing(both, outlines, [tempo], span)).toEqual(
      drawing(both.slice(1), outlines.slice(1), [tempo], span),
    );
  });

  it("si solo hay una pista, suena esa", () => {
    const only = [track("mezcla", "reference")];
    const sound = soundOf(only, [outline(10, [1, 9, 0.3])]);
    expect([sound.start, sound.end]).toEqual([1, 9]);
    expect(playing({ tracks: only })).toEqual(only);
    const wave = drawing(only, [outline(10, [1, 9, 0.3])], [tempo], {
      first: 0,
      bars: 3,
      pickup: 0,
    });
    expect(Math.max(...wave)).toBe(100);
    expect(soundOf(only, [outline(10)])).toEqual({ start: 0, end: 1, fades: 1 });
  });

  it("dibuja la banda, sin el click", () => {
    const { wave } = recording();
    // El bombo entra recién en el tercer compás, y es lo que más suena.
    expect(wave.slice(0, 2 * WAVE).every((level) => level > 10 && level < 50)).toBe(true);
    expect(wave.slice(2 * WAVE + 1).every((level) => level > 95)).toBe(true);
  });

  it("sabe cuánto suena cada instrumento en cada compás", () => {
    const [drums, keys] = levelsByBar(tracks, outlines, [tempo], { first: 2, bars: 8, pickup: 0 });
    expect(drums?.map(Math.round)).toEqual([-60, -60, 0, 0, 0, 0, 0, 0]);
    expect(keys?.every((level) => level > -1)).toBe(true);
  });

  it("el sonido se guarda en un byte sin perder lo suave", () => {
    for (const level of [0, 0.001, 0.02, 0.5, 1]) {
      const [byte = 0] = pack(Float32Array.of(level));
      expect(Math.abs(unpack(byte) - level)).toBeLessThan(0.004);
    }
    expect(pack(Float32Array.of(0.0005))[0]).toBeGreaterThan(0);
  });
});

describe("corregir el tempo de una canción", () => {
  const starts = (own: Recording) =>
    own.parts.map(({ bar }) => bars(own.tempo, own.first + bar, 1)[0]?.[0]);

  it("deja las partes y la letra en el mismo momento", () => {
    const own = recording();
    const half = retimed(own, scaled(own.tempo, 0.5), outlines);
    expect([half.first, half.bars]).toEqual([1, 4]);
    expect(half.parts.map(({ bar }) => bar)).toEqual([0, 2]);
    expect(starts(half)).toEqual(starts(own));
    // El primer renglón empezaba justo por la mitad de un compás de ahora.
    expect(half.lines.map(({ bar }) => bar)).toEqual([0, 2]);
    expect(half.wave).toHaveLength(4 * WAVE);

    const back = retimed(half, scaled(half.tempo, 2), outlines);
    expect(back.parts).toEqual(own.parts);
  });

  it("los acordes van con su compás", () => {
    const own = recording({ chords: ["D", "", "G", "A"] });
    const half = retimed(own, scaled(own.tempo, 0.5), outlines);
    expect(half.chords).toEqual(["D", "G A", "", ""]);
  });

  it("las partes que se propusieron solas se buscan de nuevo, y las de ustedes no", () => {
    const own = recording({ partsSource: "ear" });
    const again = retimed(own, own.tempo, outlines);
    // El bombo entra en el tercer compás, pero una parte dura por lo menos cuatro.
    expect(again.parts.map(({ bar, name }) => [bar, name])).toEqual([[0, "Parte 1"]]);
    expect(again.partsSource).toBe("ear");
    expect(retimed(recording(), own.tempo, outlines).parts).toEqual(own.parts);
  });

  it("los órdenes que armaron siguen diciendo lo mismo, aunque dos partes queden en una", () => {
    const parts = [0, 4, 5].map(
      (bar) => ({ bar, name: `${bar}`, kind: "verse", early: 0 }) as const,
    );
    const others = [{ id: "a", name: "Corto", order: [0, "pad", 2] as const }];
    const own = recording({ parts, order: [0, 1, 2, 1], others });
    const later = retimed(own, turned(own.tempo, 1), outlines);
    expect([later.order, later.others]).toEqual([own.order, others]);
    // Al doble de lento, las dos últimas caen en el mismo compás.
    const half = retimed(own, scaled(own.tempo, 0.5), outlines);
    expect(half.parts).toHaveLength(2);
    expect(half.order).toEqual([0, 1, 1]);
    expect(half.others).toEqual([{ id: "a", name: "Corto", order: [0, "pad", 1] }]);
  });

  it("al correr el uno, cada parte va al compás más cercano", () => {
    const own = recording();
    const moved = retimed(own, turned(own.tempo, 1), outlines);
    expect(starts(moved)).toEqual([5, 13]);
    expect(moved.parts[0]?.bar).toBe(0);
    expect(() => toSong(moved)).not.toThrow();
  });
});

describe("elegir qué pistas suenan", () => {
  it("si se apaga la que entraba primero, la canción empieza donde entra la otra", () => {
    const own = recording();
    const without = own.tracks.map((one) => (one.id === "piano" ? { ...one, kind: "guide" } : one));
    const later = retracked(own, without, outlines);
    expect([later.first, later.bars, later.pickup]).toEqual([4, 6, 0]);
    // El coro sigue empezando a los 12,5 segundos de los archivos.
    expect(later.parts.map((_, part) => startOf(later, spanOf(later, part)[0]))).toEqual([
      8.5, 12.5,
    ]);
    expect(later.wave).toHaveLength(6 * WAVE);
    // Y al volver atrás queda como estaba.
    expect(retracked(later, own.tracks, outlines)).toMatchObject({
      first: own.first,
      bars: own.bars,
      pickup: own.pickup,
      sound: own.sound,
      wave: own.wave,
    });
  });
});

describe("ponerle nombre a las partes", () => {
  /** La voz dice algo a los 3, a los 11 y a los 7 segundos: justo antes de los compases 0, 4 y 2. */
  const spoken = [
    { name: null, said: [3, 11].map((start) => ({ start, end: start + 1.2 })) },
    { name: null, said: [{ start: 7, end: 8.2 }] },
  ];
  const guided = () => named(recording({ spoken, partsSource: "voice" }), 0, "Verso");
  const parts = (own: Recording) => own.parts.map(({ bar, name }) => [bar, name]);

  it("los que entiende la app no tocan los que ya puso alguien", () => {
    const own = understood(guided(), ["Coro", "Puente"]);
    expect(parts(own)).toEqual([
      [0, "Verso"],
      [2, "Puente"],
      [4, "Verso"],
    ]);
    expect(own.partsSource).toBe("voice");
    // Lo que no se entendió queda como estaba.
    expect(understood(own, [null, null])).toBe(own);
    // Y si ya la cortaron a mano, la voz no opina.
    const byHand = recording({ spoken });
    expect(understood(byHand, ["Coro", "Puente"])).toBe(byHand);
  });

  it("si entiende que casi nada es una parte, no la deja sin partir", () => {
    const own = recording({ spoken, partsSource: "voice" });
    expect(parts(understood(own, ["Coro", ""]))).toEqual([
      [0, "Coro"],
      [2, "Parte B"],
      [4, "Coro"],
    ]);
  });

  it("lo que dice la voz se llama igual todas las veces que lo dice", () => {
    const own = guided();
    expect(parts(own)).toEqual([
      [0, "Verso"],
      [2, "Parte B"],
      [4, "Verso"],
    ]);
    expect(own.parts.map(({ kind }) => kind)).toEqual(["verse", "interlude", "verse"]);

    const chorus = renamed(own, new Map([[1, "Coro"]]));
    expect(chorus.partsSource).toBe("voice");
    expect(chorus.spoken.map(({ name }) => name)).toEqual(["Verso", "Coro"]);
    expect(parts(chorus)[1]).toEqual([2, "Coro"]);
  });

  it("si dos cosas distintas se llaman igual, cambia solo la parte que se tocó", () => {
    // Una vez dijo «Coro» y la otra «Coro, todos»: suenan distinto, y a las dos les quedó «Coro».
    const own = named(named(guided(), 0, "Coro"), 1, "Coro");
    expect(parts(own).map(([, name]) => name)).toEqual(["Coro", "Coro", "Coro"]);
    const other = renamed(own, new Map([[1, "Puente"]]));
    expect(parts(other).map(([, name]) => name)).toEqual(["Coro", "Puente", "Coro"]);
    const same = [0, 1, 2].map((part) => [part, "Coro"] as const);
    expect(renamed(own, new Map(same))).toEqual(own);
  });

  it("dos veces lo mismo puede llevar dos nombres, y ahí mandan ustedes", () => {
    const own = renamed(
      guided(),
      new Map([
        [0, "Verso 1"],
        [2, "Verso 2"],
      ]),
    );
    expect(parts(own).map(([, name]) => name)).toEqual(["Verso 1", "Parte B", "Verso 2"]);
    expect(own.partsSource).toBe("hand");
    // Lo que se escuchó no se pierde.
    expect(own.spoken).toEqual(guided().spoken);
  });

  it("el color que eligen es de todas las que se llaman igual, y sigue a la voz", () => {
    const own = repainted(guided(), "Verso", "pink");
    const colors = (one: Recording) => one.parts.map(({ color }) => color);
    expect(colors(own)).toEqual(["pink", undefined, "pink"]);
    expect(repainted(own, "Verso", "pink")).toBe(own);
    // Las partes se vuelven a buscar cada vez que cambia algo de lo que dice.
    expect(colors(named(own, 1, "Coro"))).toEqual(["pink", undefined, "pink"]);
    expect(colors(named(own, 1, "Verso"))).toEqual(["pink", "pink", "pink"]);
    expect(colors(named(own, 0, "Puente"))).toEqual([undefined, undefined, undefined]);
    expect(colors(repainted(own, "Verso"))).toEqual([undefined, undefined, undefined]);
    // Con la hoja para ordenar también, y no por eso dejan de ser las que anuncia la voz.
    const all = arrangementsOf(guided());
    const parts = all.parts.map((part) =>
      part.name === "Parte B" ? { ...part, color: "lime" as const } : part,
    );
    const lime = rearranged(guided(), { ...all, parts });
    expect(lime.partsSource).toBe("voice");
    expect(colors(named(lime, 0, "Coro"))).toEqual([undefined, "lime", undefined]);
  });

  it("al cortarlas a mano, cada una con el color de su nombre", () => {
    const own = repainted(recording(), "Coro", "red");
    expect(renamed(own, new Map([[0, "Coro"]])).parts.map(({ color }) => color)).toEqual([
      "red",
      "red",
    ]);
    expect(renamed(own, new Map([[1, "Final"]])).parts[1]?.color).toBeUndefined();
  });

  it("si no anunciaba una parte, se une con la de antes, y en el orden también", () => {
    const own = { ...guided(), order: [0, 1, 2, 1] };
    expect(named(own, 1, "Puente").order).toEqual([0, 1, 2, 1]);
    const fewer = named(own, 1, "");
    expect(parts(fewer)).toEqual([
      [0, "Verso"],
      [4, "Verso"],
    ]);
    expect(fewer.order).toEqual([0, 1, 0]);
    expect(named({ ...own, order: [0, 1, 2] }, 1, "").order).toBeNull();
  });

  it("el mismo nombre no cambia nada", () => {
    const own = recording({ partsSource: "ear" });
    expect(renamed(own, new Map([[0, "Verso"]]))).toBe(own);
    expect(renamed(own, new Map([[0, ""]]))).toBe(own);
    expect(renamed(own, new Map([[0, "x".repeat(80)]])).parts[0]?.name).toHaveLength(24);
  });
});

describe("el orden de una canción cargada", () => {
  it("se guarda con ella, y si va como se grabó no hace falta", () => {
    const own = recording();
    const all = arrangementsOf(own);
    // Es lo mismo que ve la pantalla para armarla.
    expect(all).toEqual({ ...recorded(toSong(own)), others: [] });
    expect(all.order).toEqual([0, 1]);

    const others = [{ id: "a", name: "Corto", order: [1] }];
    const turned = rearranged(own, { ...all, order: [1, 0, 1], others });
    expect(turned).toMatchObject({ order: [1, 0, 1], others, partsSource: "hand" });
    expect(arrangementsOf(turned)).toEqual({ ...all, order: [1, 0, 1], others });
    expect(rearranged(turned, all)).toMatchObject({ order: null, others: undefined });
  });

  it("sabe si las partes las cortaron ustedes", () => {
    const own = recording({ partsSource: "voice" });
    const all = arrangementsOf(own);
    expect(rearranged(own, { ...all, order: [1] }).partsSource).toBe("voice");
    const parts = all.parts.slice(0, 1);
    expect(rearranged(own, { ...all, parts, order: [0] }).partsSource).toBe("hand");
  });
});
