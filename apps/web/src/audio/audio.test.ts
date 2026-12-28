/** El motor y el lector de verdad, en el banco de `rig.ts`. */
import { beforeAll, describe, expect, it } from "vitest";
import { arrange, recorded } from "../song/arrangement";
import { demoSong } from "../song/demo";
import { passing } from "../song/endless";
import { momentSong } from "../song/moment";
import { inMemory } from "./incoming";
import { type BandScore, type BandTrack, IntakeError, MediaHost, StemError } from "./media-host";
import {
  allocate,
  audioBytes,
  CAPACITY,
  type Command,
  CRASHES,
  encodeGains,
  encodeMarks,
  LOWEST_MARGIN,
  type Marking,
  meters,
  OWN,
  type Route,
  readStatus,
  SIDES,
  SOUNDS,
  type Speech,
  type Status,
  type Timeline,
  words,
} from "./protocol";
import { BLOCK, instruments, Mail, MemoryFile, mediaModule, Rig, RUN_UP, renderDemo } from "./rig";
import { storageError } from "./storage";
import { energy, higher, strokeIn } from "./strokes";

const LEFT: Route = { left: 0, right: 0 };
/** Lo que dice una parte que no está grabada. */
const NOWHERE = -(2 ** 31);
const STEREO: Route = { left: 0, right: 1 };
const song = demoSong("short");
const [click, kick, , , , , bass, , , piano] = song.stems.map((_, stem) => stem) as number[];
const starts = song.sections.map((section) => section.start);
const [, VERSE, CHORUS] = starts as [number, number, number];
const BEAT = (song.timeline.sampleRate * 60) / song.tempo;

let demo: MemoryFile[];

beforeAll(() => {
  demo = song.stems.map((_, stem) => renderDemo(stem, song.timeline.length));
}, 60_000);

it("hasta que el motor habla, no se está saltando ni repitiendo nada", () => {
  const status = readStatus(allocate(2, 2));
  expect(status).toMatchObject({ phase: "stopped", ready: false, position: 0, entry: 0 });
  expect(status).toMatchObject({ pending: null, queued: null, looping: null, dropouts: 0 });
});

describe("la canción de ejemplo", () => {
  it("suena entera, con saltos, sin que falte audio", () => {
    const rig = new Rig(demo, song);
    expect(rig.status()).toMatchObject({ phase: "stopped", position: 0, ready: true });
    rig.run({ type: "play" });
    const chorus = song.sections[2]?.start as number;
    let loudest = 0;
    for (let turn = 0; turn < 40; turn++) {
      const target = turn % 2 ? chorus : (turn * 98_765) % song.timeline.length;
      rig.run({ type: "jump", target, when: (["now", "beat", "bar"] as const)[turn % 3] ?? "now" });
      rig.run({ type: "play" });
      loudest = Math.max(loudest, ...rig.blocks(300, 1));
    }
    expect(rig.status().dropouts).toBe(0);
    expect(loudest).toBeGreaterThan(0.5);
    expect(loudest).toBeLessThanOrEqual(1);
  });

  it("avanza al ritmo del reloj y termina sola", () => {
    const rig = new Rig(demo, song);
    rig.run({ type: "play" });
    rig.blocks(1000);
    const { position, time } = rig.status();
    expect(position).toBe(1000 * BLOCK - RUN_UP);
    // Las dos son las del final del último bloque: si no, la vista se adelantaría un bloque entero.
    expect(time).toBeCloseTo(rig.time, 6);
    rig.run({ type: "jump", target: song.timeline.length - 5000, when: "now" });
    rig.blocks(200);
    expect(rig.status().phase).toBe("stopped");
  });
});

describe("la canción armada en otro orden", () => {
  const { parts } = recorded(song);
  const eager = parts.map((part, index) => ({ ...part, early: index === 2 ? 1 : 0 }));
  const moved = arrange(song, { parts: eager, order: [0, 2, 1, 2] });
  const [, chorus, verse] = moved.sections.map((section) => section.start) as number[];
  /** Despacio, para que el limitador no cambie nada. */
  const quiet: Command = { type: "master", band: 0.3, guides: 0.3 };
  const from = (rig: Rig, target: number) => {
    rig.run(quiet, { type: "jump", target, when: "now" }, { type: "play" });
    return rig.record(60).slice(RUN_UP + 200);
  };

  it("cada parte suena igual que en la grabación", () => {
    const original = from(new Rig(demo, song), VERSE);
    expect(Math.max(...original)).toBeGreaterThan(0.02);
    expect(from(new Rig(demo, moved), verse as number)).toEqual(original);
  });

  it("pasa sola de una a otra, con lo que se adelanta, y termina", () => {
    const rig = new Rig(demo, moved);
    rig.run(quiet, { type: "jump", target: (chorus as number) - 2 * BEAT, when: "now" });
    rig.run({ type: "play" });
    // Un golpe antes de que termine la primera ya se oye lo que está grabado antes del coro.
    const before = rig.record(Math.ceil((2.5 * BEAT) / BLOCK)).slice(RUN_UP + BEAT + 200);
    const original = new Rig(demo, song);
    original.run(quiet, { type: "jump", target: CHORUS - 2 * BEAT, when: "now" });
    original.run({ type: "play" });
    expect(before).toEqual(
      original.record(Math.ceil((2.5 * BEAT) / BLOCK)).slice(RUN_UP + BEAT + 200),
    );
    rig.run({ type: "jump", target: moved.timeline.length - 3 * BEAT, when: "now" });
    rig.blocks(Math.ceil((3.2 * BEAT) / BLOCK));
    expect(rig.status()).toMatchObject({ phase: "stopped", position: 0, dropouts: 0 });
  });

  it("al saltar tocando también entra antes, y ya cuenta como la parte nueva", () => {
    const rig = new Rig(demo, moved);
    rig.run({ type: "jump", target: verse as number, when: "now" }, { type: "play" });
    rig.blocks(20);
    rig.run({ type: "jump", target: chorus as number, when: "bar" });
    while (rig.status().entry !== chorus) rig.blocks(1);
    const early = (chorus as number) - rig.status().position;
    expect(early).toBeLessThanOrEqual(BEAT);
    expect(early).toBeGreaterThan(BEAT - BLOCK);
    expect(rig.status()).toMatchObject({ phase: "playing", pending: null, dropouts: 0 });
  });

  /** Lo que dice cada parte en ese lugar, de los once números que van de cada una. */
  const each = (marks: Int32Array, place: number) =>
    [...marks].filter((_, at) => at % 11 === place);

  it("las marcas van al cuadro más cercano sin perder cuál es el primer golpe", () => {
    const beats = [0, 1000.5, 2000.6].map((frame, n) => ({ frame, downbeat: n < 2 }));
    const sections = [
      { start: 1000.5, early: 99.7 },
      { start: 2000.6, early: 0, again: 2500.2, until: 2900.8, hold: true, quiet: true },
    ];
    expect([...encodeMarks({ ...song.timeline, beats, sections })]).toEqual([
      ...[1, 1001 * 2 + 1, 2001 * 2],
      ...[1001, 100, 1001, 2 ** 31 - 1, 0, -1, -1, 1001, 0, 0, -1],
      ...[2001, 0, 2500, 2901, 3 + 8, -1, -1, NOWHERE, 0, 0, -1],
    ]);
  });

  it("y qué pistas cambian en cada parte: las que cambian igual, una sola vez", () => {
    const low = [0.5, 1];
    const sections = [
      { start: 0, early: 0 },
      { start: 1000, early: 0, gains: low },
      { start: 2000, early: 0, gains: [1, 0] },
      { start: 3000, early: 0, gains: [...low] },
    ];
    const timeline = { ...song.timeline, beats: [], sections };
    expect(each(encodeMarks(timeline), 6)).toEqual([-1, 0, 1, 0]);
    expect([...encodeGains(timeline)]).toEqual([0.5, 1, 1, 0]);
    expect(encodeGains(song.timeline)).toHaveLength(0);
  });

  it("y desde qué cuadro cambian, y cuánto tardan", () => {
    const sections = [
      { start: 0, early: 0, over: 500.4 },
      { start: 1000, early: 0, late: 100.6 },
      { start: 2000, early: 0 },
    ];
    const marks = encodeMarks({ ...song.timeline, beats: [], sections });
    expect([each(marks, 8), each(marks, 9)]).toEqual([
      [0, 101, 0],
      [500, 0, 0],
    ]);
  });

  it("y cómo se anuncia cada una, si no va como las demás", () => {
    const sections = [
      { start: 0, early: 0 },
      { start: 1000, early: 0, tell: "count" as const },
      { start: 2000, early: 0, tell: "name" as const, turns: true },
      { start: 3000, early: 0, tell: "nothing" as const, hold: true },
      { start: 4000, early: 0 },
    ];
    const marks = encodeMarks({ ...song.timeline, beats: [], sections });
    expect(each(marks, 4)).toEqual([0, 16, 32 + 4, 48 + 1, 8]);
  });

  it("y dicen con qué palabra se anuncia cada parte, y si después viene otra cosa", () => {
    const sections = [
      { start: 0, early: 0, turns: true },
      { start: 1000, early: 0 },
      { start: 2000, early: 0 },
    ];
    // La última marca no es una parte: es lo que queda sonando.
    const words = { names: [7, null], hints: [null, 9] };
    const marks = encodeMarks({ ...song.timeline, beats: [], sections }, words);
    expect([...marks]).toEqual([
      ...[0, 0, 0, 2 ** 31 - 1, 4, 7, -1, 0, 0, 0, -1],
      ...[1000, 0, 1000, 2 ** 31 - 1, 0, -1, -1, 1000, 0, 0, 9],
      ...[2000, 0, 2000, 2 ** 31 - 1, 8, -1, -1, 2000, 0, 0, -1],
    ]);
  });

  it("y de qué lugar de la grabación sale cada una, que es lo que dice el código de tiempo", () => {
    const recordedIn = (timeline: Timeline) => each(encodeMarks({ ...timeline, beats: [] }), 7);
    const { parts } = recorded(song);
    const starts = song.sections.map(({ start }) => Math.round(start)) as [number, number, number];
    const [first, second, third] = starts;
    const FROM = 30_000;
    // Así queda una canción que en los archivos empieza más adelante.
    const later = { ...song, timeline: { ...song.timeline, cuts: [{ at: 0, from: FROM }] } };
    const built = arrange(later, { parts, order: [2, 0, "click", 1, "pad"] });
    expect(recordedIn(built.timeline)).toEqual([
      ...[third + FROM, first + FROM, NOWHERE, second + FROM],
      // Ni la que no termina, ni lo que queda después de ella, están grabadas.
      ...[NOWHERE, NOWHERE],
    ]);
    expect(recordedIn(song.timeline).slice(0, -1)).toEqual(starts);
  });
});

describe("el código de tiempo para las luces", () => {
  const code = { channel: 3, pace: "30", gain: 0.3, hour: 1 } as const;
  const loudest = (samples: number[]) =>
    samples.reduce((most, one) => Math.max(most, Math.abs(one)), 0);

  it("sale solo por su canal, siempre igual de fuerte, y solo mientras suena la canción", () => {
    const rig = new Rig(demo, song, { outputs: 4 });
    rig.run({ type: "timecode", code }, { type: "master", band: 0, guides: 0 });
    expect(loudest(rig.record(20, 3))).toBe(0);
    rig.run({ type: "play" });
    rig.blocks(40);
    const said = rig.record(100, 3);
    // Un cambio que cae justo entre dos muestras deja una en cero, y nunca dos.
    expect(said.filter((one, at) => one === 0 && said[at + 1] === 0)).toEqual([]);
    expect(loudest(said)).toBeCloseTo(0.3, 5);
    for (const channel of [0, 1, 2]) expect(loudest(rig.record(20, channel))).toBe(0);
    rig.run({ type: "timecode", code: null });
    rig.blocks(2);
    expect(loudest(rig.record(20, 3))).toBe(0);
  });

  it("si el motor se cae, el que lo reemplaza sigue diciéndolo", () => {
    const rig = new Rig(demo, song, { outputs: 4 });
    rig.run({ type: "timecode", code }, { type: "play" });
    rig.blocks(40);
    crash(rig);
    rig.blocks(40);
    expect(loudest(rig.record(20, 3))).toBeCloseTo(0.3, 5);
  });
});

describe("lo que cambia solo en una parte", () => {
  const { parts } = recorded(song);
  const tracks = Object.fromEntries(song.stems.map(({ id }) => [id, 0]));
  const silent = { part: 2, scene: { tracks } };
  const built = arrange(song, { parts, order: [1, silent, 1] });
  const [, second, third] = built.sections.map((section) => section.start) as number[];
  const LITTLE = Math.ceil((0.4 * BEAT) / BLOCK);
  /** Lo más fuerte antes de que empiece esa parte, y un golpe después. */
  const around = (rig: Rig, start: number) => {
    rig.run({ type: "jump", target: start - BEAT, when: "now" }, { type: "play" });
    const before = Math.max(...rig.blocks(LITTLE));
    while (rig.status().position < start + BEAT / 2) rig.blocks(1);
    return [before, Math.max(...rig.blocks(LITTLE))] as const;
  };

  it("se calla al empezar, y en la que sigue vuelve", () => {
    const rig = new Rig(demo, built);
    const [before, inside] = around(rig, second as number);
    expect(before).toBeGreaterThan(0.02);
    expect(inside).toBeLessThan(1e-6);
    const [still, after] = around(rig, third as number);
    expect(still).toBeLessThan(1e-6);
    expect(after).toBeGreaterThan(0.02);
    expect(rig.status().dropouts).toBe(0);
  });

  it("también de a poco, y recién desde el compás que se elija", () => {
    const later = { part: 2, scene: { tracks, from: 1, over: 2 } };
    const slow = arrange(song, { parts, order: [1, later, 1] });
    const rig = new Rig(demo, slow);
    const start = slow.sections[1]?.start as number;
    /** Lo más fuerte en el compás siguiente, comparado con la misma grabación sin cambiar. */
    const plain = new Rig(demo, slow);
    plain.run({ type: "scenes", on: false });
    const heard = [0, 1, 2, 3].map((bar) => {
      const [now, usual] = [rig, plain].map((one) => {
        const target = start + bar * 4 * BEAT;
        one.run({ type: "jump", target, when: "now" }, { type: "play" });
        while (one.status().position < target + BEAT) one.blocks(1);
        return Math.max(...one.blocks(Math.ceil((2 * BEAT) / BLOCK)));
      }) as [number, number];
      return now / usual;
    });
    // Un compás como venía, dos bajando y ya no se oye.
    expect(heard[0]).toBeCloseTo(1, 1);
    expect(heard[1]).toBeGreaterThan(0.3);
    expect(heard[1]).toBeLessThan(0.9);
    expect(heard[2]).toBeGreaterThan(0.01);
    expect(heard[2]).toBeLessThan(0.3);
    expect(heard[3]).toBeLessThan(1e-6);
  });

  it("si no se les hace caso, suena como en la mezcla", () => {
    const rig = new Rig(demo, built);
    rig.run({ type: "scenes", on: false });
    expect(around(rig, second as number)[1]).toBeGreaterThan(0.02);
  });
});

describe("una parte sin final", () => {
  const { parts } = recorded(song);
  const HELD = 1;
  const built = arrange(song, { parts, order: [1, "click", 2] });
  const [, held, next] = built.sections.map((section) => section.start) as number[];
  const { again, until } = built.timeline.sections[HELD] as { again: number; until: number };
  const open = (gain = 0) => {
    const rig = new Rig(demo, built);
    // Un poco antes de que termine lo grabado.
    rig.run({ type: "jump", target: (held as number) - 2 * BEAT, when: "now" }, { type: "play" });
    if (gain > 0) rig.run({ type: "click", gain, route: STEREO });
    return rig;
  };
  const reach = (rig: Rig, done: (status: Status) => boolean) => {
    const heard: number[] = [];
    for (let n = 0; !done(rig.status()); n++) {
      expect(n, "no llegó nunca").toBeLessThan(20_000);
      heard.push(Math.max(...rig.blocks(1)));
    }
    return heard;
  };

  it("el final de la anterior se apaga, y después da vueltas en silencio", () => {
    const rig = open();
    reach(rig, ({ position }) => position > (held as number));
    // El golpe que cae justo en el compás se oye.
    expect(Math.max(...rig.blocks(60))).toBeGreaterThan(0.05);
    reach(rig, ({ position }) => position > again + BLOCK);
    expect(rig.status()).toMatchObject({ looping: HELD, dropouts: 0 });
    // Tres vueltas enteras.
    const turns = Math.ceil((3 * (until - again)) / BLOCK);
    expect(Math.max(...rig.blocks(turns))).toBeLessThan(1e-6);
    expect(rig.status()).toMatchObject({ phase: "playing", looping: HELD, dropouts: 0 });
    expect(rig.status().position).toBeLessThan(until);
  });

  it("el click no se pierde en ninguna vuelta", () => {
    const rig = open(0.5);
    reach(rig, ({ position }) => position > again + 2 * BLOCK);
    const beats = 40;
    const heard = rig.record(Math.ceil((beats * BEAT) / BLOCK));
    // Dónde arranca cada golpe: después de un rato callado.
    const hits: number[] = [];
    let quiet = 0;
    for (const [frame, sample] of heard.entries()) {
      if (Math.abs(sample) > 0.01) {
        if (quiet > BEAT / 4) hits.push(frame);
        quiet = 0;
      } else quiet++;
    }
    expect(hits.length).toBeGreaterThanOrEqual(beats - 1);
    const gaps = hits.slice(1).map((frame, n) => frame - (hits[n] as number));
    expect(gaps.every((gap) => Math.abs(gap - BEAT) < 40)).toBe(true);
  });

  it("al pedir la que sigue, entra en el compás que viene, como está grabada", () => {
    const rig = open();
    reach(rig, ({ position }) => position > again + 9 * BEAT);
    rig.run({ type: "jump", target: next as number, when: "bar" });
    reach(rig, ({ entry }) => entry === next);
    expect(rig.status()).toMatchObject({ phase: "playing", looping: null, dropouts: 0 });
    reach(rig, ({ position }) => position > (next as number) + 1000);
    expect(Math.max(...rig.blocks(200))).toBeGreaterThan(0.1);
    // Y volver a ella es volver a quedarse.
    rig.run({ type: "jump", target: again, when: "bar" });
    reach(rig, ({ entry }) => entry === again);
    rig.blocks(Math.ceil((1.5 * (until - again)) / BLOCK));
    expect(rig.status()).toMatchObject({ looping: HELD, dropouts: 0 });
  });

  it("para escuchar cómo queda, se sigue de largo", () => {
    const rig = new Rig(demo, passing(built));
    rig.run({ type: "jump", target: until - 2 * BEAT, when: "now" }, { type: "play" });
    reach(rig, ({ position }) => position > (next as number) + 1000);
    expect(rig.status()).toMatchObject({ phase: "playing", looping: null, dropouts: 0 });
  });
});

describe("los volúmenes de todo", () => {
  const start: Command[] = [{ type: "jump", target: CHORUS, when: "now" }, { type: "play" }];

  it("la perilla general mueve las pistas y el click por igual", () => {
    const [loud, soft] = [0.4, 0.1].map((gain) => {
      const rig = new Rig(demo, song);
      rig.run({ type: "master", band: gain, guides: gain });
      rig.run({ type: "click", gain: 0.5, route: STEREO }, ...start);
      rig.blocks(20);
      return rig.blocks(300)[0];
    }) as [number, number];
    expect(loud).toBeGreaterThan(0.1);
    expect(soft / loud).toBeCloseTo(0.25, 2);
  });

  it("la banda se puede bajar sin tocar el click ni la guía", () => {
    const rig = new Rig(demo, song);
    const right: Route = { left: 1, right: 1 };
    for (const [stem] of song.stems.entries()) {
      rig.run({ type: "stem", stem, gain: stem === click ? 1 : 0.5, route: right });
    }
    rig.run({ type: "stem", stem: click as number, gain: 1, route: LEFT });
    rig.run(
      { type: "role", stem: click as number, role: "guide" },
      { type: "click", gain: 0, route: LEFT },
    );
    rig.run(...start);
    rig.blocks(20);
    const [guide, band] = rig.blocks(300);
    rig.run({ type: "jump", target: CHORUS, when: "now" });
    rig.run({ type: "master", band: 0.1, guides: 1 });
    rig.blocks(20);
    const after = rig.blocks(300);
    expect(after[0]).toBeCloseTo(guide, 2);
    expect(after[1] / band).toBeCloseTo(0.1, 1);
  });

  it("cada medidor dice por qué lado sale", () => {
    const rig = new Rig(demo, song);
    for (const [stem] of song.stems.entries()) {
      rig.run({ type: "stem", stem, gain: stem === bass ? 1 : 0, route: LEFT });
    }
    rig.run({ type: "click", gain: 0.5, route: { left: 1, right: 1 } }, ...start);
    rig.blocks(200);
    const levels = meters(rig.buffers);
    const both = (from: number) => [levels[from] as number, levels[from + 1] as number];
    const [low, none] = both((bass as number) * SIDES) as [number, number];
    expect(low).toBeGreaterThan(0.02);
    expect(none).toBe(0);
    expect(both((kick as number) * SIDES)).toEqual([0, 0]);
    expect(both(demo.length * SIDES)[0]).toBe(0);
    const [left] = both((demo.length + 1) * SIDES) as [number, number];
    expect(left).toBeCloseTo(low, 1);
  });

  it("la banda baja vuelve sola, justo cuando empieza otra parte", () => {
    const rig = new Rig(demo, song);
    rig.run({ type: "stem", stem: click as number, gain: 0, route: STEREO });
    rig.run({ type: "jump", target: CHORUS - 3 * BEAT, when: "now" }, { type: "play" });
    rig.blocks(20);
    rig.run({ type: "band", lowered: true, fade: 0 }, { type: "returnBand" });
    rig.blocks(20);
    while (rig.status().position < CHORUS - 1000) expect(rig.blocks(1)).toEqual([0, 0]);
    rig.blocks(40);
    expect(rig.status().lowered).toBe(false);
    expect(Math.min(...rig.blocks(100))).toBeGreaterThan(0.1);
  });

  it("al bajar la banda queda la guía, y la canción no pierde el lugar", () => {
    const rig = new Rig(demo, song);
    rig.run({ type: "stem", stem: click as number, gain: 1, route: LEFT });
    for (const [stem] of song.stems.entries()) {
      if (stem !== click) rig.run({ type: "stem", stem, gain: 1, route: { left: 1, right: 1 } });
    }
    rig.run({ type: "role", stem: click as number, role: "guide" }, ...start);
    rig.blocks(100);
    const { position } = rig.status();
    rig.run({ type: "band", lowered: true, fade: 10_000 });
    rig.blocks(100);
    const [guide, band] = rig.blocks(300);
    expect(guide).toBeGreaterThan(0.1);
    expect(band).toBe(0);
    expect(rig.status()).toMatchObject({ lowered: true, position: position + 400 * BLOCK });
    rig.run({ type: "band", lowered: false, fade: 1000 });
    rig.blocks(20);
    expect(rig.blocks(300)[1]).toBeGreaterThan(0.1);
  });
});

describe("el click", () => {
  const plain: Marking = { sound: "beep", accent: true, every: 1, split: 1 };
  const mark = (changes: Partial<Marking>): Command => ({
    type: "marking",
    marking: { ...plain, ...changes },
  });
  /** Solo el click, por la izquierda. */
  const clicking = () => {
    const rig = new Rig(demo, song);
    for (const [stem] of song.stems.entries()) {
      rig.run({ type: "stem", stem, gain: 0, route: STEREO });
    }
    rig.run({ type: "click", gain: 1, route: LEFT });
    rig.blocks(20);
    return rig;
  };
  /** Los golpes que se oyen: después de un silencio, lo primero que suena. */
  const strokes = (heard: readonly number[]) => {
    let [count, quiet] = [0, 0];
    for (const sample of heard) {
      if (sample !== 0 && quiet > 400) count++;
      quiet = sample === 0 ? quiet + 1 : 0;
    }
    return count;
  };
  const BAR = Math.ceil((4 * BEAT) / BLOCK);

  it("con todo parado se puede oír cómo quedó, con cada sonido, y la canción no se mueve", () => {
    const heard = SOUNDS.map((sound) => {
      const rig = clicking();
      rig.run({ type: "jump", target: VERSE, when: "now" }, mark({ sound }));
      rig.blocks(20);
      const before = rig.record(5);
      rig.run({ type: "tryClick" });
      const bar = [...before, ...rig.record(2 * BAR)];
      expect(rig.status()).toMatchObject({ phase: "stopped", position: VERSE });
      expect(strokes(bar)).toBe(4);
      return bar.reduce((loudest, sample) => Math.max(loudest, sample), 0);
    });
    expect(Math.min(...heard)).toBeGreaterThan(0.2);
    // El propio, mientras no traigan ninguno, es el de siempre.
    expect(new Set(heard).size).toBe(SOUNDS.length - 1);
  });

  it("con uno propio suena ese, tan fuerte como los demás, y otro motor también lo tiene", () => {
    const { sampleRate } = song.timeline;
    const tone = Float32Array.from({ length: sampleRate }, (_, n) =>
      n < 9000 ? 0 : Math.exp((9000 - n) / 700) * Math.sin(n / 6),
    );
    const beat = strokeIn(tone, sampleRate) as Float32Array;
    const strokes = { beat, first: higher(beat) };
    const bar = (rig: Rig) => {
      rig.run({ type: "tryClick" });
      return Float32Array.from(rig.record(2 * BAR));
    };
    const rig = clicking();
    rig.run({ type: "jump", target: VERSE, when: "now" });
    rig.blocks(20);
    const usual = bar(rig);
    // Todavía no llegó: suena el de siempre.
    rig.run(mark({ sound: "own" }));
    expect(bar(rig)).toEqual(usual);
    rig.run({ type: "strokes", strokes });
    const own = bar(rig);
    expect(own).not.toEqual(usual);
    const louder = 10 * Math.log10(energy(own, sampleRate) / energy(usual, sampleRate));
    expect(louder).toBeCloseTo(0, 0);
    crash(rig);
    rig.blocks(20);
    expect(bar(rig)).toEqual(own);
    rig.run({ type: "strokes", strokes: null });
    expect(bar(rig)).toEqual(usual);
  });

  it("se cambia sonando, y otro motor lo sigue haciendo igual", () => {
    const rig = clicking();
    rig.run({ type: "jump", target: VERSE, when: "now" }, { type: "play" });
    rig.blocks(40);
    expect(strokes(rig.record(BAR))).toBe(4);
    rig.run(mark({ split: 3, sound: "wood" }));
    expect(strokes(rig.record(BAR))).toBe(12);
    crash(rig);
    rig.blocks(30);
    expect(strokes(rig.record(BAR))).toBe(12);
  });
});

describe("la memoria de otra canción", () => {
  it("sirve para la próxima, y nunca se oye lo que tenía", () => {
    // Más grande de lo que hace falta y llena de ruido.
    const used = new SharedArrayBuffer(audioBytes(demo.length + 3));
    new Float32Array(used).fill(1);
    const clean = new Rig(demo, song);
    const reused = new Rig(demo, song, { audio: used });
    const same = (count: number, steps: number) => {
      let equal = true;
      for (let n = 0; n < count; n++) {
        for (const rig of [clean, reused]) rig.blocks(1, steps);
        for (const side of [0, 1] as const) {
          const other = clean.out[side] as Float32Array;
          equal &&= (reused.out[side] as Float32Array).every((sample, at) => sample === other[at]);
        }
      }
      return equal;
    };
    for (let turn = 0; turn < 12; turn++) {
      const target = (turn * 98_765) % song.timeline.length;
      for (const rig of [clean, reused]) {
        rig.run({ type: "jump", target, when: "now" }, { type: "play" });
      }
      // Lee lo justo para saltar y se queda atrás: lo que falta tiene que ser silencio.
      expect(same(3, 1)).toBe(true);
      expect(same(300, 0)).toBe(true);
      expect(same(100, 1)).toBe(true);
    }
    expect(reused.status().dropouts).toBeGreaterThan(5);
  });
});

/** Salta con todo quieto y recién suena cuando ya está lo que sigue. */
function playFrom(rig: Rig, target: number, count: number) {
  rig.run({ type: "stop", fade: 0, rewind: false });
  rig.blocks(20);
  rig.run({ type: "jump", target, when: "now" });
  for (let n = 0; n < 400 && (rig.engineStatus().pending || n < 20); n++) rig.blocks(1);
  expect(rig.engineStatus().pending).toBeNull();
  rig.run({ type: "play" });
  return rig.record(count);
}

/** Dos canciones a la vez, con el mismo reloj, sumadas como en la salida del equipo. */
class Both {
  readonly #rigs: readonly [Rig, Rig];

  constructor(first: Rig, second: Rig) {
    this.#rigs = [first, second];
    const time = Math.max(first.time, second.time);
    first.blocks(Math.round(((time - first.time) * 44_100) / BLOCK));
    second.blocks(Math.round(((time - second.time) * 44_100) / BLOCK));
  }

  record(count: number): [number[], number[]] {
    const [first, second] = this.#rigs;
    const heard: [number[], number[]] = [[], []];
    for (let n = 0; n < count; n++) {
      heard[0].push(...first.record(1));
      heard[1].push(...second.record(1));
    }
    return heard;
  }
}

/** Cuándo le toca a un cuadro de la canción, según lo último que contó el motor. */
const timeOf = ({ position, time }: Status, frame: number) =>
  time + (frame - position) / song.timeline.sampleRate;

describe("órdenes para un instante exacto", () => {
  const enter = (target: number, countIn = 0): Command => ({
    ...{ type: "enter", target, countIn, keep: false },
  });

  it.each([
    ["compartiendo memoria", () => undefined],
    ["por mensajes", () => new Mail()],
  ])("empieza en el cuadro justo, aunque caiga en el medio de un bloque: %s", (_, mail) => {
    const plain = new Rig(demo, song);
    const rig = new Rig(demo, song, { mail: mail() });
    for (const one of [plain, rig]) {
      one.run({ type: "jump", target: VERSE, when: "now" });
      one.blocks(60);
    }
    plain.run(enter(VERSE));
    const expected = plain.record(300);
    const frames = 40 * BLOCK + 77;
    rig.engine.run(enter(VERSE), rig.time + frames / 44_100);
    const heard = rig.record(300);
    expect(heard.slice(0, frames).every((sample) => sample === 0)).toBe(true);
    expect(heard.slice(frames)).toEqual(expected.slice(0, heard.length - frames));
    // El compás cae un fundido después de la orden.
    const at = rig.engineStatus();
    expect(timeOf(at, VERSE)).toBeCloseTo(rig.time - (300 * BLOCK - frames - RUN_UP) / 44_100, 9);
  });

  it("una canción pega con otra en el compás, sin que falte ni sobre un cuadro", () => {
    const first = new Rig(demo, song);
    const second = new Rig(demo, song);
    const both = new Both(first, second);
    first.run({ type: "jump", target: CHORUS, when: "now" }, { type: "play" });
    both.record(100);
    const end = song.timeline.sections.at(-1)?.start as number;
    const at = timeOf(first.status(), end);
    // Como se lo pide en la app: un rato antes, y sin saber en qué bloque va a caer.
    second.engine.run(enter(0), at - RUN_UP / 44_100);
    while (first.time < at + 0.5) both.record(20);
    expect(first.status().phase).toBe("playing");
    expect(second.status().phase).toBe("playing");
    // La otra lleva recorrido justo lo que la primera se pasó del final.
    expect(second.status().position).toBe(first.status().position - end);
  });

  it("lo que se había pedido se puede olvidar", () => {
    const rig = new Rig(demo, song);
    rig.engine.run(enter(0), rig.time + 0.1);
    rig.engine.run({ type: "stop", fade: 0, rewind: true }, rig.time + 0.2);
    rig.blocks(10);
    rig.run({ type: "forget" });
    expect(rig.blocks(200)).toEqual([0, 0]);
    expect(rig.status()).toMatchObject({ phase: "stopped", position: 0 });
  });

  it("varias van en su orden, y las de un mismo instante como se las pidió", () => {
    const rig = new Rig(demo, song);
    const at = rig.time + 0.2;
    rig.engine.run({ type: "click", gain: 1, route: LEFT }, at + 0.1);
    rig.engine.run({ type: "stem", stem: bass as number, gain: 0, route: STEREO }, at);
    rig.engine.run(enter(0, 4), at);
    song.stems.forEach((_, stem) => {
      rig.engine.run({ type: "stem", stem, gain: 0, route: STEREO }, at - 0.1);
    });
    rig.blocks(Math.floor((0.2 * 44_100) / BLOCK));
    // El click se prende después del primer golpe de la cuenta: recién se oye el segundo.
    expect(rig.blocks(150)).toEqual([0, 0]);
    const [left, right] = rig.blocks(150);
    expect(left).toBeGreaterThan(0.1);
    expect(right).toBe(0);
  });

  it("lo que ya pasó se hace enseguida", () => {
    const rig = new Rig(demo, song);
    rig.engine.run(enter(0), rig.time - 3);
    rig.blocks(10);
    expect(rig.status()).toMatchObject({ phase: "playing", position: 10 * BLOCK - RUN_UP });
  });

  it("si el motor se cae antes, el que lo reemplaza la cumple igual", () => {
    const rig = new Rig(demo, song);
    rig.run({ type: "play" });
    rig.blocks(100);
    const at = rig.time + 0.5;
    rig.engine.run({ type: "stop", fade: 0, rewind: true }, at);
    crash(rig);
    rig.blocks(50);
    expect(rig.status().phase).toBe("playing");
    while (rig.time < at + 0.05) rig.blocks(1);
    expect(rig.status()).toMatchObject({ phase: "stopped", position: 0 });
  });
});

describe("un momento sin canción", () => {
  const moment = (what: "click" | "pad" | "both", changes = {}) =>
    momentSong(
      {
        title: "Oración",
        moment: { what, key: "D", tempo: 120, beatsPerBar: 4, beatUnit: 4, ...changes },
      },
      44_100,
    );

  it.each([
    ["compartiendo memoria", () => undefined],
    ["por mensajes", () => new Mail()],
  ])("sin ninguna pista, el click da vueltas y no termina: %s", (_, mail) => {
    const rig = new Rig([], moment("click"), { mail: mail() });
    rig.run({ type: "click", gain: 1, route: LEFT }, { type: "enter", ...SOON });
    // Medio minuto: son varias vueltas. En cada golpe se oye el click, y justo antes nada.
    const beats = Array.from({ length: 60 }, () => ({ loud: 0, before: 0 }));
    for (let n = 0; n < (30 * 44_100) / BLOCK; n++) {
      const beat = (n * BLOCK - RUN_UP) / 22_050;
      const [left, right] = rig.blocks(1);
      const here = beats[Math.floor(beat)];
      if (here) here.loud = Math.max(here.loud, left);
      if (here && beat % 1 > 0.9) here.before = Math.max(here.before, beat % 1 < 0.99 ? left : 0);
      expect(right).toBe(0);
    }
    for (const { loud, before } of beats) {
      expect(loud).toBeGreaterThan(0.1);
      expect(before).toBeLessThan(0.01);
    }
    expect(rig.engineStatus()).toMatchObject({ phase: "playing", dropouts: 0 });
  });

  it("el del pad no hace nada de ruido", () => {
    const rig = new Rig([], moment("pad"));
    rig.run({ type: "click", gain: 1, route: LEFT }, { type: "enter", ...SOON });
    expect(rig.blocks(3000)).toEqual([0, 0]);
    expect(rig.status().phase).toBe("playing");
  });
});

/** Entrar por el principio, sin cuenta. */
const SOON = { target: 0, countIn: 0, keep: false };

// Cada una toca casi una canción entera: en una máquina ocupada pasa los cinco segundos de siempre.
describe("la voz que anuncia las partes", { timeout: 30_000 }, () => {
  const { parts } = recorded(song);
  /** Cuatro números y después el nombre de cada parte, en el orden en que se grabaron. */
  const NUMBERS = 4;
  /** Cada palabra es un nivel parejo: así se sabe cuál suena. La primera es el 1. */
  const spoken = (order: readonly number[]): Speech => ({
    words: Array.from({ length: NUMBERS + parts.length }, (_, word) =>
      new Float32Array(5000).fill((word + 1) / 100),
    ),
    ...{ numbers: NUMBERS, ends: [], lead: 0 },
    names: order.map((part) => NUMBERS + part),
  });
  const named = (part: number) => [NUMBERS + part + 1, 2, 3, 4];
  /** Empieza a contar, sin nada más que se oiga. */
  const alone = (rig: Rig) => {
    for (const stem of song.stems.keys()) {
      rig.run({ type: "stem", stem, gain: 0, route: STEREO });
    }
    // El click que viene de fábrica termina de apagarse.
    rig.blocks(10);
    rig.run({ type: "enter", target: 0, countIn: 4, keep: false });
    return rig;
  };
  const talking = (order: readonly number[], mail?: Mail) =>
    alone(new Rig(demo, arrange(song, { parts, order }), { speech: spoken(order), mail }));
  /** Qué dice hasta que termina, o en esa cantidad de golpes. */
  const said = (rig: Rig, beats = Number.POSITIVE_INFINITY) => {
    const heard = [0];
    for (let at = 0; at < beats * BEAT; at += BLOCK) {
      const word = Math.round(rig.blocks(1)[0] * 100);
      if (word !== heard.at(-1)) heard.push(word);
      if (at > 0 && rig.engineStatus().phase === "stopped") break;
    }
    return heard.filter((word) => word > 0);
  };

  it.each([
    ["compartiendo memoria", () => undefined],
    ["por mensajes", () => new Mail()],
  ])("dice la que viene, en el orden en que se toca: %s", (_, mail) => {
    expect(said(talking([0, 1, 2, 3], mail()))).toEqual([0, 1, 2, 3].flatMap(named));
    expect(said(talking([0, 2, 1], mail()))).toEqual([0, 2, 1].flatMap(named));
  });

  it("si la canción trae su voz, habla solo donde esa se equivocaría", () => {
    const cues = { type: "role", stem: piano as number, role: "cues" } as const;
    const usual = talking([0, 1, 2, 3]);
    usual.run(cues);
    expect(said(usual)).toEqual(named(0));
    // Después de la intro y del coro no viene lo que se grabó. Después del verso, sí.
    const moved = talking([0, 2, 1, 2]);
    moved.run(cues);
    expect(said(moved)).toEqual([0, 2, 1].flatMap(named));
  });

  it("con otro motor sigue diciendo lo mismo, y por donde se la mandó", () => {
    const rig = talking([0, 1, 2, 3]);
    rig.run({ type: "voice", gain: 0.5, route: LEFT });
    // Ya terminó la cuenta.
    rig.blocks(Math.ceil((5 * BEAT) / BLOCK));
    crash(rig);
    rig.blocks(60);
    let most = [0, 0];
    while (rig.status().position < VERSE) {
      const now = rig.blocks(1);
      most = most.map((peak, side) => Math.max(peak, now[side] as number));
    }
    // Lo más fuerte es el nombre. Con las dos partes sumadas en un solo lado, va al mismo volumen.
    expect(most[0]).toBeCloseTo((NUMBERS + 2) / 200, 3);
    expect(most[1]).toBe(0);
  });

  it("si nadie le enseñó palabras, no hace ruido", () => {
    const rig = new Rig(demo, song);
    rig.run({ type: "voice", gain: 1, route: STEREO });
    expect(said(alone(rig), 40)).toEqual([]);
  });
});

describe("sin memoria compartida", () => {
  it("suena exactamente igual, muestra por muestra", () => {
    const together = new Rig(demo, song);
    const mailed = new Rig(demo, song, { mail: new Mail() });
    let loud = false;
    // También para atrás, y más de lo que entra en la memoria.
    for (const [turn, target] of [CHORUS, VERSE, 98_765, 0, CHORUS + 4321].entries()) {
      const count = turn === 0 ? Math.ceil((CAPACITY * 1.5) / BLOCK) : 250;
      const expected = playFrom(together, target, count);
      expect(playFrom(mailed, target, count)).toEqual(expected);
      loud ||= expected.some((sample) => sample > 0.2);
    }
    expect(loud).toBe(true);
    expect(mailed.engineStatus().dropouts).toBe(0);
  });

  it("salta tocando sin que falte audio", () => {
    const rig = new Rig(demo, song, { mail: new Mail() });
    rig.run({ type: "play" });
    for (let turn = 0; turn < 40; turn++) {
      const target = turn % 2 ? CHORUS : (turn * 98_765) % song.timeline.length;
      rig.run({ type: "jump", target, when: (["now", "beat", "bar"] as const)[turn % 3] ?? "now" });
      rig.run({ type: "play" });
      expect(Math.max(...rig.blocks(300, 1))).toBeLessThanOrEqual(1);
    }
    expect(rig.engineStatus().dropouts).toBe(0);
  });

  it("la pantalla se entera de todo, un instante después", () => {
    const rig = new Rig(demo, song, { mail: new Mail() });
    rig.run({ type: "jump", target: CHORUS, when: "now" }, { type: "play" });
    rig.blocks(300);
    const { position, time, ...seen } = rig.status();
    const now = rig.engineStatus();
    expect(now).toMatchObject(seen);
    // La hora es la del mismo momento que la posición, así se puede calcular por dónde va.
    const late = now.time - time;
    expect(late).toBeGreaterThanOrEqual(0);
    expect(late).toBeLessThan(0.03);
    expect(now.position - position).toBeCloseTo(late * song.timeline.sampleRate, 0);
    expect(meters(rig.buffers)[(demo.length + OWN) * SIDES]).toBeGreaterThan(0.05);
  });

  it("cuenta lo menos que hubo guardado, y vuelve a empezar cuando se lo consulta", () => {
    const rig = new Rig(demo, song, { mail: new Mail() });
    const lowest = () => Atomics.exchange(words(rig.buffers), LOWEST_MARGIN, CAPACITY);
    rig.run({ type: "play" });
    rig.blocks(400);
    lowest();
    rig.blocks(400, 0);
    const short = lowest();
    expect(short).toBeGreaterThan(CAPACITY - 420 * BLOCK - 3 * 4096);
    expect(short).toBeLessThan(CAPACITY - 380 * BLOCK);
    rig.blocks(200);
    lowest();
    rig.blocks(100);
    expect(lowest()).toBeGreaterThan(short);
  });

  it("al hilo de audio nunca le llega todo de golpe", () => {
    const mail = new Mail();
    const rig = new Rig(demo, song, { mail });
    rig.run({ type: "jump", target: CHORUS, when: "now" });
    rig.blocks(3, 0);
    // El motor no contesta: el lector manda dos paquetes y espera.
    let sent = 0;
    while (rig.apart?.sender.free && rig.media.step() && sent < 50) sent++;
    expect(sent).toBeLessThanOrEqual(3);
  });

  it("la memoria del que cierra la usa el próximo, y nunca se oye lo que tenía", () => {
    const first = new Rig(demo, song, { mail: new Mail() });
    first.run({ type: "play" });
    first.blocks(500);
    const { receiver } = first.apart as NonNullable<typeof first.apart>;
    const { audio } = receiver.buffers;
    receiver.close();
    const next = new Rig(demo, song, { mail: new Mail() });
    expect(next.apart?.receiver.buffers.audio).toBe(audio);
    expect(playFrom(next, VERSE, 200)).toEqual(playFrom(new Rig(demo, song), VERSE, 200));
    const other = new Rig(demo, song, { mail: new Mail() });
    expect(other.apart?.receiver.buffers.audio).not.toBe(audio);
  });

  it("en un repertorio entero alcanza con la de dos canciones", () => {
    const seen = new Set<ArrayBufferLike>();
    const open = (files: MemoryFile[], what = song) => {
      const { receiver } = new Rig(files, what, { mail: new Mail() }).apart as NonNullable<
        Rig["apart"]
      >;
      if (files.length > 0) seen.add(receiver.buffers.audio);
      return receiver;
    };
    let playing = open(demo);
    for (let turn = 0; turn < 6; turn++) {
      // La que sigue se abre con la otra sonando, y puede tener menos pistas o ninguna.
      const next = turn === 3 ? open([], momentSong(PRAYER, 44_100)) : open(demo.slice(turn % 2));
      playing.close();
      playing = next;
    }
    playing.close();
    expect(seen.size).toBe(2);
  });
});

describe("cada lado", () => {
  it("manda el click a la izquierda y la banda a la derecha", () => {
    const rig = new Rig(demo, song);
    const right: Route = { left: 1, right: 1 };
    song.stems.forEach((_, stem) => {
      rig.run({ type: "stem", stem, gain: 0, route: right });
    });
    rig.run({ type: "stem", stem: click as number, gain: 1, route: LEFT });
    rig.run({ type: "play" });
    rig.blocks(20);
    const onlyClick = rig.blocks(400);
    expect(onlyClick[0]).toBeGreaterThan(0.05);
    expect(onlyClick[1]).toBe(0);

    rig.run({ type: "stem", stem: click as number, gain: 0, route: LEFT });
    rig.run({ type: "stem", stem: piano as number, gain: 1, route: right });
    rig.blocks(40);
    const onlyPiano = rig.blocks(400);
    expect(onlyPiano[0]).toBe(0);
    expect(onlyPiano[1]).toBeGreaterThan(0.05);
  });

  it("mezcla en la salida solo lo que tiene volumen", () => {
    const rig = new Rig(demo, song);
    song.stems.forEach((_, stem) => {
      rig.run({ type: "stem", stem, gain: 0, route: STEREO });
    });
    rig.run({ type: "play" });
    rig.blocks(40);
    expect(rig.blocks(200)).toEqual([0, 0]);
    rig.run({ type: "stem", stem: bass as number, gain: 1, route: STEREO });
    rig.run({ type: "stem", stem: kick as number, gain: 1, route: STEREO });
    rig.run({ type: "jump", target: song.sections[2]?.start as number, when: "now" });
    expect(Math.min(...rig.blocks(400))).toBeGreaterThan(0.2);
  });
});

const PRAYER = {
  title: "Oración",
  moment: { what: "pad", key: "D", tempo: 72, beatsPerBar: 4, beatUnit: 4 } as const,
};

/** Una excepción en el medio del cálculo deja al motor inservible, igual que un pánico. */
function crash(rig: Rig) {
  const load = Atomics.load;
  Atomics.load = () => {
    Atomics.load = load;
    throw new WebAssembly.RuntimeError("unreachable");
  };
  rig.blocks(1);
  expect(Atomics.load).toBe(load);
  expect(words(rig.buffers)[CRASHES]).toBe(1);
  // Hasta que el motor nuevo dice en qué anda.
  rig.blocks(10);
}

describe("cuando algo falla", () => {
  it.each([
    ["compartiendo memoria", () => undefined],
    ["por mensajes", () => new Mail()],
  ])("si se cae el lector, otro sigue y no se nota: %s", (_, mail) => {
    const whole = new Rig(demo, song);
    const hurt = new Rig(demo, song, { mail: mail() });
    expect(playFrom(hurt, VERSE, 600)).toEqual(playFrom(whole, VERSE, 600));
    for (let turn = 0; turn < 3; turn++) {
      // Más de medio segundo sin nadie que lea.
      const heard: number[] = [];
      for (let n = 0; n < 250; n++) {
        hurt.blocks(1, 0);
        heard.push(...(hurt.out[0] as Float32Array));
      }
      expect(heard).toEqual(whole.record(250));
      hurt.replaceReader();
      expect(hurt.record(600)).toEqual(whole.record(600));
    }
    expect(hurt.engineStatus().dropouts).toBe(0);
  });

  it("si no hay lugar para guardar una pista, queda dicho por qué", () => {
    const file = new MemoryFile();
    file.write = () => {
      throw new DOMException("no entra", "QuotaExceededError");
    };
    const host = new MediaHost(mediaModule, [file]);
    expect(() => host.renderDemo(0, true)).toThrow(StemError);
    expect(storageError(host.refusal).at(0)).toMatchObject({ problem: "full", stem: 0 });
  });

  it("una pista a medio guardar no se da por buena", () => {
    const half = new MemoryFile();
    const { bytes } = demo[2] as MemoryFile;
    half.bytes = bytes.slice(0, bytes.length / 2);
    expect(() => new Rig([demo[0] as MemoryFile, half], song)).toThrow(new StemError(1, "damaged"));
  });

  it("levanta otro motor en el mismo punto y con la misma mezcla", () => {
    const rig = new Rig(demo, song);
    const chorus = song.sections[2]?.start as number;
    rig.run({ type: "stem", stem: click as number, gain: 0, route: STEREO });
    rig.run({ type: "jump", target: chorus, when: "now" }, { type: "play" });
    rig.blocks(500);
    const before = rig.status();

    crash(rig);
    const [left, right] = rig.blocks(60);
    expect(Math.min(left, right)).toBeGreaterThan(0.1);
    const after = rig.status();
    expect(after.phase).toBe("playing");
    expect(after.position - before.position).toBeGreaterThan(0);
    expect(after.position - before.position).toBeLessThanOrEqual(72 * BLOCK);
  });

  it("si la banda estaba baja, no vuelve de golpe", () => {
    const rig = new Rig(demo, song);
    rig.run({ type: "role", stem: click as number, role: "guide" });
    rig.run({ type: "master", band: 0.5, guides: 0.5 });
    rig.run({ type: "stem", stem: click as number, gain: 0, route: STEREO });
    rig.run({ type: "jump", target: CHORUS, when: "now" }, { type: "play" });
    rig.run({ type: "band", lowered: true, fade: 0 });
    rig.blocks(100);
    expect(rig.blocks(50)).toEqual([0, 0]);
    crash(rig);
    expect(rig.status()).toMatchObject({ phase: "playing", lowered: true });
    expect(rig.blocks(300)).toEqual([0, 0]);
    rig.run({ type: "band", lowered: false, fade: 0 });
    expect(Math.max(...rig.blocks(300))).toBeGreaterThan(0.05);
  });

  it("si tenía que volver con la parte que sigue, vuelve ahí y no antes", () => {
    const rig = new Rig(demo, song);
    rig.run({ type: "stem", stem: click as number, gain: 0, route: STEREO });
    rig.run({ type: "jump", target: CHORUS - 16 * BEAT, when: "now" }, { type: "play" });
    rig.run({ type: "band", lowered: true, fade: 0 }, { type: "returnBand" });
    rig.blocks(100);
    crash(rig);
    rig.blocks(100);
    expect(rig.status()).toMatchObject({ phase: "playing", lowered: true });
    while (rig.status().position < CHORUS + 4 * BEAT) rig.blocks(20);
    expect(rig.status().lowered).toBe(false);
  });

  it("una pista que se corta no calla a las demás", () => {
    const files = demo.map((file) => {
      const copy = new MemoryFile();
      copy.bytes = file.bytes;
      return copy;
    });
    const rig = new Rig(files, song);
    rig.run({ type: "play" });
    rig.blocks(100);
    (files[piano as number] as MemoryFile).broken = true;
    rig.run({ type: "jump", target: song.sections[2]?.start as number, when: "now" });
    expect(Math.min(...rig.blocks(800))).toBeGreaterThan(0.2);
    expect(rig.media.failedStems()).toEqual([piano]);
    expect(rig.status().dropouts).toBe(0);
  });

  it("dice qué pista no se puede abrir y por qué", () => {
    const text = new MemoryFile();
    text.bytes = new TextEncoder().encode("esto no es audio ".repeat(200));
    const files = [demo[0] as MemoryFile, text];
    const media = new MediaHost(mediaModule, files, allocate(2, 2));
    expect(() => media.open()).toThrow(new StemError(1, "unsupported"));
  });

  it("si el disco no responde, la canción sigue corriendo y vuelve en su lugar", () => {
    const rig = new Rig(demo, song);
    rig.run({ type: "play" });
    const blocks = Math.ceil(CAPACITY / BLOCK) + 200;
    rig.blocks(blocks, 0);
    expect(rig.status().dropouts).toBe(1);
    rig.blocks(50, 2);
    expect(rig.status()).toMatchObject({ dropouts: 1, position: (blocks + 50) * BLOCK - RUN_UP });
    expect(Math.min(...rig.blocks(400, 2))).toBeGreaterThan(0.1);
  });
});

describe("cargar una canción nueva", () => {
  /** Las pistas del himno, como si fueran archivos que alguien acaba de elegir. */
  const chosen = new Map<number, MemoryFile>();
  beforeAll(() => {
    for (const stem of [click, bass, piano] as number[]) {
      const file = new MemoryFile();
      new MediaHost(mediaModule, [file]).renderDemo(stem, true);
      chosen.set(stem, file);
    }
  });

  const keep = (stem: number, guides = false, to = new MemoryFile()) => {
    const host = new MediaHost(mediaModule, [chosen.get(stem) as MemoryFile, to]);
    const told: number[] = [];
    host.onProgress = (part) => told.push(part);
    const reply = host.intake("keep", { rate: 48_000, guides });
    return { ...reply, to, told, outline: host.list(0), small: host.list(1) };
  };

  it("lee cada pista entera y la guarda a la frecuencia de la canción", () => {
    const { frames, damaged, peak, told, outline, small, to } = keep(piano as number);
    const seconds = song.timeline.length / song.timeline.sampleRate;
    expect(frames / 48_000).toBeCloseTo(seconds, 3);
    expect([damaged, peak > 0.05]).toEqual([false, true]);
    expect(outline.length).toBeCloseTo(seconds * 20, -1);
    expect(small.length).toBeCloseTo((seconds * 48_000) / 4, -2);
    // Avisa cuánto va, siempre para adelante.
    expect(told.length).toBeGreaterThan(20);
    expect(told).toEqual([...told].sort((a, b) => a - b));
    expect(told.at(-1)).toBeCloseTo(1);

    const again = new MediaHost(mediaModule, [to]);
    expect(again.intake("probe", {})).toEqual({ rate: 48_000, frames });
    again.intake("piece", { from: 24_000, frames: 4800 });
    expect(again.list(1)).toHaveLength(4800);
    again.intake("small", { guides: false });
    expect(again.list(1).length).toBe(small.length);
  });

  it("reconoce qué es cada una, y el tempo y el tono al escucharlas", () => {
    const host = new MediaHost(mediaModule, []);
    const files = ["01 Click.wav", "02 Bajo.wav", "Órgano.m4a", "Pista 9.wav"];
    expect(host.intake("families", { files, song: null })).toEqual(["click", "bass", "keys", null]);

    const [ticks, low, high] = [click, bass, piano].map(
      (stem, at) => keep(stem as number, at === 0).small,
    );
    const empty = new Float32Array();
    const request = { rate: 48_000, together: false };
    const heard = host.intake("listen", request, [ticks, empty, low, high] as Float32Array[]);
    expect(heard.click?.segments).toHaveLength(1);
    expect(heard.click?.segments[0]).toMatchObject({
      bpm: song.tempo,
      beatsPerBar: 4,
      beatUnit: 4,
    });
    expect(heard.click?.segments[0]?.start).toBeCloseTo(0, 2);
    expect(heard.guide).toBeNull();
    expect(heard.key?.key).toBe("D");
  });

  it("dice por qué un archivo no sirve", () => {
    const text = new MemoryFile();
    text.bytes = new TextEncoder().encode("esto no es música ".repeat(500));
    const host = new MediaHost(mediaModule, [text, new MemoryFile()]);
    expect(() => host.intake("keep", { rate: 48_000, guides: false })).toThrow(IntakeError);
    expect(() => host.intake("probe", {})).toThrow("unsupported");
  });

  it("si no entra en el equipo, deja dicho qué contestó el navegador", () => {
    const full = new MemoryFile();
    const refusal = new DOMException("lleno", "QuotaExceededError");
    full.write = () => {
      throw refusal;
    };
    const host = new MediaHost(mediaModule, [chosen.get(bass as number) as MemoryFile, full]);
    expect(() => host.intake("keep", { rate: 44_100, guides: false })).toThrow("unwritable");
    expect(host.refusal).toBe(refusal);
  });

  it("una canción se puede tocar aunque le falte una pista", () => {
    const missing = new MemoryFile();
    const files = [chosen.get(bass as number) as MemoryFile, missing];
    const host = new MediaHost(mediaModule, files);
    expect(() => host.open()).toThrow(StemError);
    host.open(undefined, true);
    expect(host.failedStems()).toEqual([1]);
  });
});

describe("armar una canción con sus acordes", () => {
  const around = ["G", "D/F#", "Em7", "C"].map((name) => [name, 4] as const);
  const score: BandScore = {
    bpm: 100,
    beatsPerBar: 4,
    beatUnit: 4,
    style: "steady",
    parts: [2, 4].map((strength) => ({ strength, chords: [...around, ...around] })),
  };
  const play = (track: BandTrack, sounds = instruments()) => {
    const to = new MemoryFile();
    const host = new MediaHost(mediaModule, [inMemory(sounds), to]);
    const told: number[] = [];
    host.onProgress = (part) => told.push(part);
    return { ...host.intake("band", { score, track }), to, told, outline: host.list(0) };
  };

  it("todas las pistas duran lo mismo, y al escucharlas están el tempo y el tono", () => {
    const seconds = (16 * 4 * 60) / 100;
    const small = (["drums", "bass", "piano"] as const).map((track) => {
      const { frames, peak, outline, told, to } = play(track);
      expect(frames / 44_100).toBeCloseTo(seconds + 4, 2);
      expect(peak).toBeGreaterThan(0.05);
      expect(peak).toBeLessThan(1);
      expect(outline.length).toBeCloseTo((seconds + 4) * 20, -1);
      // La segunda parte va más fuerte que la primera.
      const half = Math.round((seconds / 2) * 20);
      expect(loudest(outline.subarray(half, 2 * half))).toBeGreaterThan(
        loudest(outline.subarray(0, half)),
      );
      expect(told).toEqual([...told].sort((a, b) => a - b));
      expect(told.at(-1)).toBeCloseTo(1);
      const saved = new MediaHost(mediaModule, [to]);
      expect(saved.intake("probe", {})).toEqual({ rate: 44_100, frames });
      saved.intake("small", { guides: false });
      return saved.list(1);
    });
    const [drums, low, high] = small as [Float32Array, Float32Array, Float32Array];
    const listener = new MediaHost(mediaModule, []);
    const request = { rate: 44_100, together: false };
    const none = new Float32Array();
    const { tempo } = listener.intake("listen", request, [none, none, drums, none]);
    expect(tempo?.segments[0]?.bpm).toBeCloseTo(100, 0);
    const notes = low.map((sample, at) => sample + (high[at] ?? 0));
    expect(listener.intake("listen", request, [none, none, none, notes]).key?.key).toBe("G");
  });

  it("si los sonidos no se bajaron bien, lo dice", () => {
    expect(() => play("bass", instruments().subarray(0, 1000))).toThrow("damaged");
  });
});

const loudest = (outline: Float32Array) => outline.reduce((max, one) => Math.max(max, one), 0);
