import { describe, expect, it } from "vitest";
import { arrange } from "../song/arrangement";
import { arrangementsOf, type Recording, retracked, toSong, WAVE } from "../song/recording";
import type { Score } from "../song/score";
import { composed } from "../song/sheet";
import { bytesOf, compose, EVERYONE } from "./compose";

const TEXT = `Intro: G | D

Verso 1
[G]Caminamos por la [D]orilla
[Em]con el sol que va sa[C]liendo

Coro
[C]Y cantamos todos [G]juntos

Verso 2
Las gaviotas van pasando
y se escuchan desde lejos

Coro`;

/** A 120, cada compás dura dos segundos: un renglón son cuatro. */
const score = (text = TEXT, news: Partial<Score> = {}): Score => ({
  ...{ bpm: 120, beatsPerBar: 4, beatUnit: 4, style: "steady", band: ["drums", "bass", "piano"] },
  ...composed(text),
  ...news,
});

const build = (one: Score, before?: Recording) =>
  compose({
    ...{ id: "a", title: "La orilla", credits: "Alguien", score: one, fades: 60 },
    played: EVERYONE.filter((who) => one.band.includes(who)).map((who, index) => ({
      who,
      file: `cancion-a-${index + (before ? 10 : 0)}.flac`,
      outline: new Uint8Array(60 * 20).fill(200),
    })),
    before,
  }).recording;

const parts = ({ parts }: Recording) => parts.map(({ name, bar }) => [name, bar]);

describe("la canción que tocó la banda", () => {
  it("tiene las partes en el orden en que se tocan, cada una en su compás", () => {
    const one = build(score());
    expect(parts(one)).toEqual([
      ["Intro", 0],
      ["Verso 1", 2],
      ["Coro", 10],
      ["Verso 2", 14],
      ["Coro", 22],
    ]);
    expect(one).toMatchObject({ first: 0, bars: 26, pickup: 0, key: "G", partsSource: "hand" });
    expect(one.wave).toHaveLength(26 * WAVE);
  });

  it("cada parte va del color que le eligieron", () => {
    const own = score();
    const pink = own.pieces.map((one) =>
      one.name === "Coro" ? { ...one, color: "pink" as const } : one,
    );
    const { sections } = toSong(build({ ...own, pieces: pink }));
    expect(sections.map(({ kind, color }) => color ?? kind)).toEqual([
      ...["intro", "verse", "pink", "verse", "pink"],
    ]);
  });

  it("trae la letra con los acordes, y los compases donde nadie canta", () => {
    const { sections } = toSong(build(score()));
    expect(sections[0]).toMatchObject({ kind: "intro", lines: [], chords: ["G", "D"] });
    expect(sections[1]?.lines).toEqual([
      { text: "[G]Caminamos por la [D]orilla", bar: 0 },
      { text: "[Em]con el sol que va sa[C]liendo", bar: 4 },
    ]);
    expect(sections[3]?.lines[1]).toEqual({ text: "[Em]y se escuchan desde [C]lejos", bar: 4 });
  });

  it("el primer golpe es el primer cuadro, y lo último que suena no se corta", () => {
    const { timeline, tempo } = toSong(build(score()));
    expect(tempo).toBe(120);
    expect(timeline.beats[0]).toEqual({ frame: 0, downbeat: true });
    expect(timeline.cuts).toEqual([{ at: 0, from: 0 }]);
    expect(timeline.length).toBe(60 * 44_100);
  });

  it("sin una pista, sigue empezando y terminando en el mismo lugar", () => {
    const one = build(score());
    const outlines = [0, 1, 2].map((who) => new Uint8Array(1200).fill(200, who === 0 ? 0 : 100));
    const without = one.tracks.map((track) => ({ ...track, on: track.id !== "drums" }));
    const { first, bars, sound } = retracked(one, without, outlines);
    expect({ first, bars, sound }).toEqual({ first: 0, bars: 26, sound: one.sound });
  });

  it("se sabe cuánto va a ocupar", () => {
    // 26 compases de dos segundos: dos pistas estéreo y el bajo, que va en una sola.
    expect(bytesOf(score())).toBe(52 * 44_100 * 10);
  });
});

describe("armarla de nuevo", () => {
  const first = build(score());

  it("conserva lo que ajustaron después", () => {
    const [drums, ...others] = first.tracks;
    const edited: Recording = {
      ...first,
      added: 7,
      manner: { shift: 2, speed: 1 },
      tracks: [{ ...drums, name: "Bata", on: false } as (typeof first.tracks)[number], ...others],
    };
    const again = build(score(TEXT, { bpm: 90 }), edited);
    expect(again).toMatchObject({ id: "a", added: 7, manner: { shift: 2, speed: 1 } });
    expect(again.tracks[0]).toMatchObject({ id: "drums", name: "Bata", on: false });
    expect(again.tracks[0]?.file).toBe("cancion-a-10.flac");
    expect(again.tracks[1]).toMatchObject({ id: "bass", name: "Bajo", on: true });
  });

  it("el tono que corrigieron queda, salvo que ahora la canción esté en otro", () => {
    const minor = { ...first, key: "Em" };
    expect(build(score(TEXT, { bpm: 90 }), minor).key).toBe("Em");
    expect(build(score("Verso\n[A]Uno [D]dos [E]tres [A]cuatro"), minor).key).toBe("A");
  });

  it("los órdenes siguen a sus partes aunque cambien de lugar", () => {
    // Sin la intro, y con el coro dos veces al final.
    const order = [1, 2, 3, 4, 4];
    const others = [{ id: "x", name: "Corta", order: [2, 4] }];
    const again = build(score(TEXT.replace("Coro\n[C]", "Precoro\n[D]Vamos\n\nCoro\n[C]")), {
      ...first,
      ...{ order, others },
    });
    const { order: usual, others: left, parts } = arrangementsOf(again);
    const names = (order: typeof usual) =>
      arrange(toSong(again), { parts, order }).sections.map(({ name }) => name);
    expect(names(usual)).toEqual(["Verso 1", "Coro", "Verso 2", "Coro", "Coro"]);
    expect(left.map(({ order }) => names(order))).toEqual([["Coro", "Coro"]]);
  });
});
