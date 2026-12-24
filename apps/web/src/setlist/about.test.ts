import { describe, expect, it, vi } from "vitest";
import { recorded } from "../song/arrangement";
import { demoSong, HYMN } from "../song/demo";
import type { Manner } from "../song/manner";
import type { Recording } from "../song/recording";
import { between, planned } from "../song/setlist";
import { aboutEntry, everySong, lastingAll, songCount } from "./about";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key) ?? null });

const LOWER: Manner = { shift: -2, speed: 1 };
const FASTER: Manner = { shift: 0, speed: 1.25 };

/** Ocho compases de dos segundos. */
const recording = (id: string, manner?: Manner): Recording => ({
  ...{ id, added: 1, title: id, credits: "Alguien", key: "D", otherKey: null, manner },
  ...{ sampleRate: 44_100, sound: { start: 0, end: 16, fades: 16 }, left: [], pickup: 0 },
  tracks: [{ id: "0", file: "x", name: "Piano", kind: "keys", on: true, damaged: false }],
  tempo: [{ start: 0, bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: 8 }],
  ...{ tempoSource: "click", partsSource: "voice", order: null, first: 0, bars: 8 },
  parts: [{ bar: 0, name: "Verso", kind: "verse", early: 0 }],
  ...{ lines: [], chords: [], wave: Array(128).fill(50), spoken: [] },
});
const songs = everySong([recording("uno"), recording("dos", LOWER)]);
const facts = (id: string, manner?: Manner) => {
  const about = aboutEntry({ ...planned(id, ""), manner }, songs);
  return about && [about.key, about.tempo, about.seconds];
};

describe("lo que se cuenta de cada canción de un repertorio", () => {
  it("si ahí no eligieron nada, es como la tocan siempre", () => {
    expect(facts("uno")).toEqual(["D", 120, 16]);
    expect(facts("dos")).toEqual(["C", 120, 16]);
  });

  it("si eligieron, vale eso, contado desde la grabación", () => {
    expect(facts("uno", LOWER)).toEqual(["C", 120, 16]);
    expect(facts("dos", LOWER)).toEqual(["C", 120, 16]);
    expect(facts("dos", FASTER)).toEqual(["D", 150, 12.8]);
    expect(facts("dos", { shift: 0, speed: 1 })).toEqual(["D", 120, 16]);
  });

  it("el himno también va en el tono que le hayan puesto", () => {
    const [key, tempo] = facts(HYMN) ?? [];
    expect([key, tempo]).toEqual(["D", 84]);
    store.set(`tono ${HYMN}`, JSON.stringify(LOWER));
    expect(everySong([]).get(HYMN)?.key).toBe("C");
    store.clear();
  });

  it("va en el orden que eligieron para ese día, y si lo borraron, como siempre", () => {
    const others = [{ id: "corto", name: "Corto", order: ["pad" as const] }];
    const every = everySong([{ ...recording("tres", FASTER), others }]);
    const as = (order?: string) => {
      const about = aboutEntry({ ...planned("tres", ""), order }, every);
      return about && [about.form.name, about.parts.length, about.seconds, about.recorded.seconds];
    };
    expect(as()).toEqual(["Siempre", 1, 12.8, 16]);
    expect(as("corto")).toEqual(["Corto", 1, 0, 0]);
    expect(as("borrado")).toEqual(["Siempre", 1, 12.8, 16]);
  });

  it("los órdenes del himno también se ven", () => {
    const one = { id: "corto", name: "Corto", order: [0, 1] };
    const saved = { ...recorded(demoSong("full")), others: [one] };
    store.set(`arreglo ${HYMN}`, JSON.stringify(saved));
    const forms = everySong([]).get(HYMN)?.forms ?? [];
    expect(forms.map(({ name, parts }) => [name, parts.length])).toEqual([
      ["Siempre", 8],
      ["Corto", 2],
    ]);
    store.clear();
  });

  it("lo que dura todo cuenta cada una a su tempo, y un momento no suma", () => {
    const pad = { what: "pad", key: "G", tempo: 72, beatsPerBar: 4, beatUnit: 4 } as const;
    const entries = [
      { ...planned("uno", ""), manner: FASTER },
      between("Oración", pad),
      planned("dos", ""),
      planned("borrada", ""),
    ];
    expect(lastingAll(entries, songs)).toBeCloseTo(28.8);
    expect(songCount(entries)).toBe("3 canciones");
    expect(songCount(entries.slice(0, 2))).toBe("1 canción");
  });
});
