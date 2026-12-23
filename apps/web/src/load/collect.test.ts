import { describe, expect, it } from "vitest";
import { type Chosen, collect } from "./collect";
import { zipped } from "./zip.fixture";

const pack = (path: string, ...names: string[]): Chosen => ({
  path,
  file: zipped(names.map((name) => ({ name, content: name }))),
});
const loose = (path: string, type = ""): Chosen => ({ path, file: new Blob(["x"], { type }) });

async function sorted(...chosen: Chosen[]) {
  const { bundles, refused } = await collect(chosen);
  return {
    songs: bundles.map(({ name, tracks }) => [name, ...tracks.map(({ path }) => path)]),
    refused: refused.map(({ name, problem }) => `${name}: ${problem}`),
  };
}

describe("juntar las pistas de una canción", () => {
  it("un ZIP es una canción, sin lo que no es audio", async () => {
    const zip = pack(
      "Digno.zip",
      "Digno/Track 10.wav",
      "Digno/Track 2.wav",
      "Digno/Letra.pdf",
      "__MACOSX/Digno/._Track 2.wav",
      "Digno/._Track 2.wav",
    );
    expect(await sorted(zip)).toEqual({
      songs: [["Digno", "Digno/Track 2.wav", "Digno/Track 10.wav"]],
      refused: [],
    });
  });

  it("los archivos sueltos también", async () => {
    expect(await sorted(loose("Click.wav"), loose("Bajo.mp3"))).toEqual({
      songs: [["", "Bajo.mp3", "Click.wav"]],
      refused: [],
    });
  });

  it("varios ZIP son varias canciones, salvo que sean pedazos del mismo", async () => {
    const parts = [
      pack("Digno-20261223T101500Z-001.zip", "Digno/Click.wav"),
      pack("Digno-20261223T101500Z-002.zip", "Digno/Bajo.wav"),
      pack("Santo.zip", "Click.wav"),
    ];
    expect((await sorted(...parts)).songs).toEqual([
      ["Digno", "Digno/Bajo.wav", "Digno/Click.wav"],
      ["Santo", "Click.wav"],
    ]);
  });

  it("un ZIP con varias canciones se separa por carpeta", async () => {
    const album = pack(
      "Domingo.zip",
      "Domingo/Digno/Click.wav",
      "Domingo/Digno/Voces/Coro.wav",
      "Domingo/Digno/Bajo.wav",
      "Domingo/Santo/Guía.wav",
      "Domingo/Santo/Piano.wav",
    );
    expect((await sorted(album)).songs).toEqual([
      [
        "Digno",
        "Domingo/Digno/Bajo.wav",
        "Domingo/Digno/Click.wav",
        "Domingo/Digno/Voces/Coro.wav",
      ],
      ["Santo", "Domingo/Santo/Guía.wav", "Domingo/Santo/Piano.wav"],
    ]);
    // Acá las carpetas son familias de instrumentos.
    const one = pack("Digno.zip", "Click y guía/Click.wav", "Click y guía/Guía.wav", "Bajo/DI.wav");
    expect((await sorted(one)).songs).toHaveLength(1);
  });

  it("abre un ZIP que está adentro de otro", async () => {
    const inner = await zipped([{ name: "Click.wav", content: "x" }]).arrayBuffer();
    const outer = zipped([{ name: "Digno.zip", content: new Uint8Array(inner), packed: true }]);
    expect((await sorted({ path: "Todo.zip", file: outer })).songs).toEqual([
      ["Digno", "Click.wav"],
    ]);
  });

  it("dice qué no se pudo usar", async () => {
    const rar = { path: "Santo", file: new Blob(["Rar!\x1a\x07"]) };
    const cut = { path: "Digno.zip", file: new Blob(["PK\x03\x04 y nada más"]) };
    const { songs, refused } = await sorted(
      rar,
      cut,
      loose("Bajo.ogg"),
      loose("foto.jpg"),
      loose("Carpeta/tapa.jpg"),
      loose("audio sin nombre", "audio/mpeg"),
    );
    expect(songs).toEqual([["", "audio sin nombre"]]);
    expect(refused).toEqual([
      "Santo: packed",
      "Digno.zip: cut",
      "Bajo.ogg: other",
      "foto.jpg: other",
    ]);
  });

  it("un archivo sin nada adentro es una descarga que se cortó", async () => {
    const zip = zipped([
      { name: "Click.wav", content: "x" },
      { name: "Bajo.wav", content: "" },
    ]);
    const empty = { path: "Piano.wav", file: new Blob([]) };
    expect(await sorted({ path: "Digno.zip", file: zip }, empty)).toEqual({
      songs: [["Digno", "Click.wav"]],
      refused: ["Bajo.wav: cut", "Piano.wav: cut"],
    });
  });

  it("una carpeta arrastrada es una canción", async () => {
    const files = [loose("Digno/Click.wav"), loose("Digno/Baterías/Bombo.wav")];
    expect((await sorted(...files)).songs).toEqual([
      ["Digno", "Digno/Baterías/Bombo.wav", "Digno/Click.wav"],
    ]);
  });
});
