import { describe, expect, it } from "vitest";
import { unzip, ZipError } from "./zip";
import { type Item, zipped } from "./zip.fixture";

const all = () => true;

async function contents(blob: Blob) {
  const found = await unzip(blob, all);
  return Promise.all(
    found.map(async ({ path, source }) => {
      const stream =
        source.unpacked === null
          ? source.blob.stream()
          : source.blob.stream().pipeThrough(new DecompressionStream("deflate-raw"));
      return [path, await new Response(stream).text(), source.unpacked];
    }),
  );
}

const song: Item[] = [
  { name: "Digno/", content: "" },
  { name: "Digno/Click.wav", content: "tic tac" },
  { name: "Digno/Bajo.wav", content: "dum ".repeat(200), packed: true },
];

describe("abrir un ZIP", () => {
  it("encuentra cada archivo, comprimido o no, sin sacarlo", async () => {
    const expected = [
      ["Digno/Click.wav", "tic tac", null],
      ["Digno/Bajo.wav", "dum ".repeat(200), 800],
    ];
    expect(await contents(zipped(song))).toEqual(expected);
    expect(await contents(zipped(song, { comment: "bajado de algún lado" }))).toEqual(expected);
    // Los de más de 4 GB guardan los números en otro lado.
    expect(await contents(zipped(song, { long: true }))).toEqual(expected);
  });

  it("solo devuelve lo que interesa", async () => {
    const found = await unzip(zipped(song), (path) => path.endsWith("Bajo.wav"));
    expect(found.map(({ path }) => path)).toEqual(["Digno/Bajo.wav"]);
  });

  it("entiende las tildes de una Mac y las de un Windows viejo", async () => {
    const windows = Uint8Array.from([0x47, 0x75, 0xa1, 0x61, 0x2e, 0x77, 0x61, 0x76]);
    const names = [
      { name: "Guía.wav", content: "a" },
      { name: "Batería.wav", content: "b", flags: 0x800 },
      { name: windows, content: "c" },
      { name: "Pistas\\Órgano.wav", content: "d" },
    ];
    const found = await unzip(zipped(names), all);
    expect(found.map(({ path }) => path)).toEqual([
      "Guía.wav",
      "Batería.wav",
      "Guía.wav",
      "Pistas/Órgano.wav",
    ]);
  });

  it("dice qué le pasa al que no se puede abrir", async () => {
    const good = zipped(song);
    const problem = (blob: Blob) =>
      unzip(blob, all).then(
        () => "ninguno",
        (error: unknown) => (error instanceof ZipError ? error.problem : String(error)),
      );
    // Una descarga que se cortó, y una página de error guardada como si fuera el ZIP.
    expect(await problem(good.slice(0, good.size - 30))).toBe("cut");
    expect(await problem(new Blob(["<html>404</html>"]))).toBe("cut");
    expect(await problem(new Blob([]))).toBe("cut");
    // El índice está, pero le falta el principio.
    expect(await problem(good.slice(40))).toBe("cut");
    expect(await problem(zipped([{ name: "a.wav", content: "x", flags: 1 }]))).toBe("locked");
    expect(await problem(zipped([{ name: "a.wav", content: "x", method: 12 }]))).toBe("strange");
  });

  it("vacío no es un error", async () => {
    expect(await unzip(zipped([]), all)).toEqual([]);
  });
});
