import { describe, expect, it } from "vitest";
import { crc32 } from "../audio/crc";
import { collect } from "../load/collect";
import { unzip } from "../load/zip";
import { zipped } from "../load/zip.fixture";
import type { Recording } from "../song/recording";
import type { Item } from "../song/scene";
import type { Setlist } from "../song/setlist";
import {
  type CopiedSong,
  type Copy,
  fromBase64,
  INDEX,
  readCopy,
  toBase64,
  written,
} from "./format";
import { carried, packed, plainName } from "./make-copy";
import { LARGEST, packedSize, zip } from "./zip";

const bytes = (text: string) => new TextEncoder().encode(text);

const recording: Recording = {
  id: "abc123",
  added: 1,
  title: "Firme",
  credits: "",
  key: "D",
  otherKey: null,
  sampleRate: 44_100,
  sound: { start: 2, end: 18, fades: 19 },
  tracks: [
    {
      id: "0",
      file: "cancion-abc123-0.flac",
      name: "Bajo",
      kind: "bass",
      on: true,
      damaged: false,
    },
    {
      id: "1",
      file: "cancion-abc123-1.flac",
      name: "Click",
      kind: "click",
      on: false,
      damaged: false,
    },
  ],
  left: [],
  tempo: [{ start: 0, bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: 9 }],
  tempoSource: "click",
  first: 1,
  bars: 8,
  pickup: 0,
  parts: [
    { bar: 0, name: "Verso", kind: "verse", early: 0 },
    { bar: 4, name: "Coro", kind: "chorus", early: 1, color: "pink" },
  ],
  partsSource: "hand",
  order: [0, 1, "pad", 1],
  others: [
    { id: "corto", name: "Corto", order: [1] },
    { id: "uno", name: "Domingo", order: [0], setlist: "domingo" },
  ],
  lines: [{ text: "[D]Canta", bar: 0 }],
  chords: ["D", "", "", "", "G"],
  wave: Array.from({ length: 128 }, (_, n) => n % 100),
  spoken: [{ name: "Coro", said: [{ start: 8, end: 9 }], color: "pink" }],
  manner: { shift: -2, speed: 1.05 },
  themes: ["Santa Cena"],
  hour: 5,
};
const setlist: Setlist = {
  id: "domingo",
  added: 1,
  name: "",
  date: "2026-12-27",
  entries: [
    { id: "a", title: "Firme", note: "", pass: "go", song: "abc123", order: "uno" },
    {
      id: "b",
      title: "Oración",
      note: "Bajito",
      pass: "wait",
      moment: { what: "pad", key: "D", tempo: 72, beatsPerBar: 4, beatUnit: 4 },
    },
  ],
};
const file = (path: string) => ({ path, size: path.length, crc: crc32(bytes(path)) });
const song: CopiedSong = {
  recording,
  files: [file("Firme/01 Bajo.flac"), file("Firme/02 Click.flac")],
  outlines: [toBase64(Uint8Array.of(0, 127, 255)), ""],
  own: { mezcla: { channels: { 0: { level: 0.5, muted: false } } } },
};
const copy: Copy = { songs: [song], setlists: [setlist] };
const read = (changed: object) => () =>
  readCopy(JSON.stringify({ app: "worshipflow", version: 1, ...copy, ...changed }));
const withSong = (changes: Partial<Recording>) =>
  read({ songs: [{ ...song, recording: { ...recording, ...changes } }] });

describe("el archivo para llevar una canción a otro equipo", () => {
  it("la suma es la de cualquier ZIP, también de a pedazos", () => {
    expect(crc32(bytes("123456789"))).toBe(0xcbf43926);
    expect(crc32(bytes("6789"), crc32(bytes("12345")))).toBe(0xcbf43926);
  });

  it("es un ZIP como los demás: se abre con lo mismo que abre los que se compran", async () => {
    const files = ["Ñandú/01 Batería.flac", "suelto.txt"].map((path) => ({
      path,
      content: new Blob([path]),
      crc: crc32(bytes(path)),
    }));
    const made = zip(files, new Date(2026, 11, 27, 10, 30, 8));
    expect(made.size).toBe(
      packedSize(files.map(({ path, content }) => ({ path, size: content.size }))),
    );
    const found = await unzip(made, () => true);
    expect(found.map(({ path }) => path)).toEqual(["Ñandú/01 Batería.flac", "suelto.txt"]);
    expect(await found[0]?.source.blob.text()).toBe("Ñandú/01 Batería.flac");
    expect(packedSize([{ path: "x", size: LARGEST }])).toBeGreaterThan(LARGEST);
  });

  it("lo que se escribe en uno se lee igual en el otro", () => {
    expect(readCopy(written(copy))).toEqual(copy);
    expect(fromBase64(song.outlines[0] as string)).toEqual(Uint8Array.of(0, 127, 255));
    const long = Uint8Array.from({ length: 20_000 }, (_, n) => n % 256);
    expect(fromBase64(toBase64(long))).toEqual(long);
  });

  it("con algo que cambia en una parte también, y avisa a las apps que no lo entenderían", () => {
    const version = (one: Copy) => JSON.parse(written(one)).version;
    expect(version(copy)).toBe(1);
    const staged = { part: 1, scene: { tracks: { 0: 0.35 }, pad: true } };
    for (const changes of [
      { order: [0, staged] },
      { others: [{ id: "x", name: "X", order: [staged] }] },
    ]) {
      const changed = { ...copy, songs: [{ ...song, recording: { ...recording, ...changes } }] };
      expect(version(changed)).toBe(2);
      expect(readCopy(written(changed))).toEqual(changed);
    }
  });

  it("y con una que termina antes o cambia de a poco, que las apps de antes tocarían entera", () => {
    for (const item of [
      { part: 1, less: 2 },
      { part: 1, scene: { tracks: { 0: 0 }, over: 4 } },
      { part: 1, scene: { pad: true, from: 1 } },
    ]) {
      const changed = {
        ...copy,
        songs: [{ ...song, recording: { ...recording, order: [0, item] } }],
      };
      expect(JSON.parse(written(changed)).version).toBe(4);
      expect(readCopy(written(changed))).toEqual(changed);
    }
  });

  it("y con una indicación para los que tocan, aunque sea lo único distinto", () => {
    const order = [0, { part: 1, hint: "Suave" }, { part: 1, less: 2, hint: "Entra la batería" }];
    const changed = { ...copy, songs: [{ ...song, recording: { ...recording, order } }] };
    expect(JSON.parse(written(changed)).version).toBe(5);
    expect(readCopy(written(changed))).toEqual(changed);
    for (const hint of ["", 3, "x".repeat(41), null]) {
      const wrong = { ...recording, order: [{ part: 1, hint: hint as string }] };
      expect(withSong(wrong), `${hint}`).toThrow("copia: damaged");
    }
  });

  it("la voz guía va sola, y una app de antes avisa que no la entiende", () => {
    const samples = Int16Array.from([0, 1, -1, 32_767, -32_768]);
    // Un pedazo de otro más grande: tienen que ir solo los suyos.
    const some = Int16Array.from([9, ...samples, 9]).subarray(1, 6);
    const voice = [packed({ id: "coro", samples: some })];
    const text = written({ songs: [], setlists: [], voice });
    expect(readCopy(text)).toEqual({ songs: [], setlists: [], voice });
    expect(JSON.parse(text).version).toBe(3);
    const back = fromBase64(voice[0]?.samples ?? "");
    expect(new Int16Array(back.slice().buffer)).toEqual(samples);
    for (const wrong of [
      ...[
        [],
        "coro",
        [{ id: "coro" }],
        [{ id: "coro", samples: "" }],
        [{ id: "", samples: "AAAA" }],
      ],
      ...[[{ id: "coro", samples: "no es" }], [{ id: "coro", samples: "A".repeat(400_000) }]],
    ]) {
      const other = JSON.stringify({ ...JSON.parse(text), voice: wrong });
      expect(() => readCopy(other), JSON.stringify(wrong).slice(0, 60)).toThrow("damaged");
    }
  });

  it("lo que no se entiende no se usa", () => {
    const damaged = "copia: damaged";
    expect(() => readCopy("{")).toThrow(damaged);
    expect(() => readCopy("null")).toThrow(damaged);
    expect(read({ app: "otra" })).toThrow(damaged);
    expect(read({ songs: undefined })).toThrow(damaged);
    expect(read({ version: 6 })).toThrow("copia: newer");
    // Con ese nombre interno se escribiría en cualquier lado.
    expect(withSong({ id: "../otra" })).toThrow(damaged);
    expect(withSong({ title: 3 as unknown as string })).toThrow(damaged);
    expect(withSong({ key: "H" })).toThrow(damaged);
    expect(withSong({ bars: 1e9 })).toThrow(damaged);
    expect(
      withSong({ tempo: [{ start: 0, bpm: 0, beatsPerBar: 4, beatUnit: 4, bars: 9 }] }),
    ).toThrow(damaged);
    // Partes que no existen, o desordenadas.
    expect(withSong({ order: [2] })).toThrow(damaged);
    expect(withSong({ order: [{ part: 2, scene: { pad: true } }] })).toThrow(damaged);
    const loud = { part: 1, scene: { tracks: { 0: 50 } } };
    expect(withSong({ order: [loud] })).toThrow(damaged);
    for (const odd of [
      { less: -1 },
      { less: 1.5 },
      { scene: { over: 1e9 } },
      { scene: { from: "1" } },
    ]) {
      expect(withSong({ order: [{ part: 1, ...odd } as Item] })).toThrow(damaged);
    }
    expect(withSong({ others: [{ id: "x", name: "X", order: [7] }] })).toThrow(damaged);
    expect(withSong({ parts: recording.parts.toReversed(), order: null, others: [] })).toThrow(
      damaged,
    );
    const odd = recording.parts.map((part) => ({ ...part, color: "url(x)" as "pink" }));
    expect(withSong({ parts: odd })).toThrow(damaged);
    // Una pista de más, sin su archivo.
    expect(read({ songs: [{ ...song, files: song.files.slice(1) }] })).toThrow(damaged);
    expect(read({ setlists: [{ ...setlist, date: "mañana" }] })).toThrow(damaged);
    expect(
      read({
        setlists: [{ ...setlist, entries: [{ id: "a", title: "x", note: "", pass: "go" }] }],
      }),
    ).toThrow(damaged);
  });

  it("los órdenes que son de otro repertorio no viajan", () => {
    expect(carried(recording, []).others?.map(({ id }) => id)).toEqual(["corto"]);
    expect(carried(recording, [setlist]).others?.map(({ id }) => id)).toEqual(["corto", "uno"]);
  });

  it("los nombres sirven para un archivo en cualquier sistema", () => {
    expect(plainName('¿Quién? "Él" / Vivo: 2/3', "x")).toBe("¿Quién Él Vivo 2 3");
    expect(plainName("...", "Canción")).toBe("Canción");
    expect(plainName("a".repeat(200), "x")).toHaveLength(80);
  });
});

describe("abrirlo en otro equipo", () => {
  const items = (index = written(copy)) => [
    { name: INDEX, content: index },
    ...song.files.map(({ path }) => ({ name: path, content: path })),
  ];

  it("se reconoce entre lo que eligieron, y no se toma por pistas sueltas", async () => {
    const other = { path: "Santo.zip", file: zipped([{ name: "Click.wav", content: "x" }]) };
    const { bundles, copies, refused } = await collect([
      { path: "Firme.zip", file: zipped(items()) },
      other,
    ]);
    expect(bundles.map(({ name }) => name)).toEqual(["Santo"]);
    expect(refused).toEqual([]);
    expect(copies).toHaveLength(1);
    expect(copies[0]?.songs[0]?.recording.title).toBe("Firme");
    expect(await copies[0]?.sources.get("Firme/01 Bajo.flac")?.blob.text()).toBe(
      "Firme/01 Bajo.flac",
    );
  });

  it("también si la volvieron a comprimir, si la descomprimieron o si va adentro de otro ZIP", async () => {
    const inside = items().map(({ name, content }) => ({
      name: `Copia/${name}`,
      content,
      packed: true,
    }));
    const again = await collect([{ path: "Copia.zip", file: zipped(inside) }]);
    expect(again.copies[0]?.sources.get("Firme/02 Click.flac")?.unpacked).toBe(19);

    const open = items().map(({ name, content }) => ({
      path: `Copia/${name}`,
      file: new Blob([content]),
    }));
    const folder = await collect(open);
    expect(folder.bundles).toEqual([]);
    expect(folder.refused).toEqual([]);
    expect(await folder.copies[0]?.sources.get("Firme/02 Click.flac")?.blob.text()).toBe(
      "Firme/02 Click.flac",
    );

    const box = zipped([
      { name: "Firme.zip", content: new Uint8Array(await zipped(items()).arrayBuffer()) },
    ]);
    expect((await collect([{ path: "Todo.zip", file: box }])).copies).toHaveLength(1);
  });

  it("si llegó mal se dice, y si es de una app más nueva también", async () => {
    const bad = await collect([{ path: "Firme.zip", file: zipped(items("{")) }]);
    expect(bad.refused).toEqual([{ name: "Firme.zip", problem: "damaged" }]);
    const newer = JSON.stringify({ app: "worshipflow", version: 9 });
    const next = await collect([{ path: "Firme.zip", file: zipped(items(newer)) }]);
    expect(next.refused).toEqual([{ name: "Firme.zip", problem: "newer" }]);
  });
});
