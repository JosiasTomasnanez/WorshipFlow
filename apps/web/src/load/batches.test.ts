import { describe, expect, it } from "vitest";
import type { Recording, Source } from "../song/recording";
import { allOf, batches, loaded } from "./batches";
import type { Chosen } from "./collect";

const file = (path: string, size = 1): Chosen => ({ path, file: new Blob(["x".repeat(size)]) });
const song = (id: string, name: string, size: number, more: Partial<Source> = {}) =>
  ({ id, source: { name, size, at: 0, of: 1, ...more } }) as Recording;
const paths = (chosen: readonly Chosen[]) =>
  batches(chosen).map(({ files }) => files.map(({ path }) => path));

describe("repartir lo que se eligió", () => {
  it("cada ZIP va por su cuenta, y las pistas sueltas todas juntas", () => {
    const chosen = [
      file("Canciones/Digno.zip"),
      file("Click.wav"),
      file("Santo.ZIP"),
      file("b.mp3"),
    ];
    expect(paths(chosen)).toEqual([["Click.wav", "b.mp3"], ["Canciones/Digno.zip"], ["Santo.ZIP"]]);
  });

  it("los pedazos en que Drive parte una carpeta no se separan", () => {
    const pieces = ["Digno-20261223T101500Z-001.zip", "Digno-20261223T101500Z-002.zip"];
    expect(paths([...pieces, "Santo.zip"].map((path) => file(path)))).toEqual([
      pieces,
      ["Santo.zip"],
    ]);
  });

  it("no cuenta lo que agrega una Mac", () => {
    expect(paths([file("__MACOSX/._Digno.zip"), file("Digno.zip")])).toEqual([["Digno.zip"]]);
  });
});

describe("saltear los que ya están", () => {
  const [digno] = batches([file("Canciones/Digno.zip", 10)]);
  const ids = (...songs: Recording[]) =>
    digno && (allOf(songs, digno)?.map(({ id }) => id) ?? null);

  it("por el nombre y el tamaño del ZIP, aunque se lo haya bajado dos veces", () => {
    const old = { id: "de antes" } as Recording;
    expect(ids(old, song("a", "Digno (1).zip", 10))).toEqual(["a"]);
  });

  it("si cambió, es otro", () => {
    expect(ids(song("a", "Digno.zip", 11), song("b", "Santo.zip", 10))).toBeNull();
  });

  it("si de un ZIP con varias falta alguna, hay que abrirlo, y las demás no se repiten", () => {
    const first = song("a", "Digno.zip", 10, { of: 2 });
    const second = song("b", "Digno.zip", 10, { at: 1, of: 2 });
    expect(ids(second, first)).toEqual(["a", "b"]);
    expect(ids(second)).toBeNull();
    const zip = { name: "Digno.zip", size: 10 };
    expect(loaded([second], zip, 0)).toBeUndefined();
    expect(loaded([second], zip, 1)).toBe(second);
  });

  it("las pistas sueltas no salen de ningún ZIP", () => {
    const [loose] = batches([file("Click.wav", 10)]);
    expect(loose && allOf([song("a", "Click.wav", 10)], loose)).toBeNull();
  });
});
