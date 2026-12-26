import { describe, expect, it, vi } from "vitest";
import { arranged } from "../song/arrangement";
import { HYMN } from "../song/demo";
import type { Manner } from "../song/manner";
import type { Recording } from "../song/recording";
import { between, type Entry, type Moment, planned } from "../song/setlist";
import { playablesIn } from "./acts";

vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });

const recording = (id: string, sampleRate: number, manner?: Manner): Recording => ({
  manner,
  ...{ id, added: 1, title: id, credits: "", key: "D", otherKey: null, sampleRate },
  ...{ sound: { start: 0, end: 16, fades: 16 }, left: [], pickup: 0, first: 0, bars: 8 },
  tracks: [{ id: "0", file: "x", name: "Piano", kind: "keys", on: true, damaged: false }],
  tempo: [{ start: 0, bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: 8 }],
  ...{ tempoSource: "click", partsSource: "voice", order: null },
  parts: [{ bar: 0, name: "Verso", kind: "verse", early: 0 }],
  ...{ lines: [], chords: [], wave: Array(128).fill(50), spoken: [] },
});
const songs = [recording("uno", 44_100), recording("dos", 48_000)];
const pad: Moment = { what: "pad", key: "G", tempo: 72, beatsPerBar: 4, beatUnit: 4 };
const slots = (...entries: Entry[]) => playablesIn(songs)(entries);
const rate = (entry: ReturnType<typeof slots>[number]) => entry?.song.timeline.sampleRate;

describe("lo que se toca de un repertorio", () => {
  it("son las canciones de este equipo, el himno y los momentos", () => {
    const [one, hymn, moment, lost] = slots(
      planned("uno", ""),
      planned(HYMN, ""),
      between("Oración", pad),
      planned("borrada", "La que borraron"),
    );
    expect(one).toMatchObject({ song: { title: "uno" }, adjust: "#ajustar/uno" });
    expect(hymn?.song.id).toBe(HYMN);
    expect(moment?.song).toMatchObject({ title: "Oración", stems: [] });
    // La que falta deja su lugar vacío: el número de las demás no cambia.
    expect(lost).toBeNull();
  });

  it("la que va dos veces es la misma: si van seguidas, no se abre de nuevo", () => {
    const [first, , again] = slots(planned("uno", ""), planned("dos", ""), planned("uno", ""));
    expect(again).toBe(first);
  });

  it("cada una va en su tono, y si ahí no eligieron otro, en el de siempre", () => {
    const [LOWER, FASTER] = [
      { shift: -2, speed: 1 },
      { shift: 0, speed: 1.1 },
    ];
    const songs = [recording("uno", 44_100, LOWER)];
    const entry = planned("uno", "");
    const [usual, faster, recorded, hymn] = playablesIn(songs)([
      entry,
      { ...entry, manner: FASTER },
      { ...entry, manner: { shift: 0, speed: 1 } },
      { ...planned(HYMN, ""), manner: LOWER },
    ]);
    const heard = [usual, faster, recorded, hymn].map((one) => one && [one.song.key, one.manner]);
    expect(heard).toEqual([
      ["C", LOWER],
      ["D", FASTER],
      ["D", { shift: 0, speed: 1 }],
      ["C", LOWER],
    ]);
    expect(faster?.song.tempo).toBeCloseTo(132);
    // Para volver a la grabación hay que saber cómo era.
    for (const one of [usual, faster])
      expect(one?.recorded).toMatchObject({ key: "D", tempo: 120 });
    // Son la misma canción: la mezcla y el orden valen para todas.
    expect(faster?.song.id).toBe(usual?.song.id);
  });

  it("si agregan una en el medio, las demás siguen siendo las mismas", () => {
    const find = playablesIn(songs);
    const [one, moment] = [planned("uno", ""), between("Oración", pad)];
    const [first, second] = find([one, moment]);
    const [again, , last] = find([one, planned("dos", ""), moment]);
    expect(again).toBe(first);
    expect(last).toBe(second);
  });

  it("un momento sale por el mismo lugar que la canción que tiene al lado", () => {
    const moment = () => between("Oración", pad);
    expect(slots(moment(), planned("dos", "")).map(rate)).toEqual([48_000, 48_000]);
    expect(slots(planned("dos", ""), moment()).map(rate)).toEqual([48_000, 48_000]);
    // Con una de cada lado manda la que viene: es la que tiene que entrar justo.
    expect(slots(planned("dos", ""), moment(), planned("uno", "")).map(rate)[1]).toBe(44_100);
    expect(slots(moment()).map(rate)).toEqual([44_100]);
  });

  it("como la muestra la pantalla es el mismo objeto que se dejó listo", () => {
    for (const one of slots(planned("uno", ""), planned(HYMN, ""), between("Oración", pad))) {
      if (!one) throw new Error("falta");
      expect(arranged(one.song, one.saved)).toBe(arranged(one.song, one.saved));
    }
  });
});
