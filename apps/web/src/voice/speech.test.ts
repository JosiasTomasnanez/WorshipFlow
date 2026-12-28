import { describe, expect, it } from "vitest";
import { built } from "../audio/rig";
import { demoSong } from "../song/demo";
import { HINTS, hintAs } from "../song/hints";
import { plainName, spokenAs } from "./names";
import { speechOf, unpack, type Voice } from "./speech";

/** Tres números y dos nombres, de cien cuadros. Cada palabra suena a un nivel distinto. */
const voice: Voice = {
  rate: 1000,
  lead: 20,
  words: { 1: [50, 100], 2: [200, 100], 3: [350, 100], coro: [500, 100], "verso 2": [650, 100] },
};
const sound = new Float32Array(1600).map((_, at) => {
  const places = Object.values(voice.words);
  return places.findIndex(([from, length]) => at >= from * 2 && at < (from + length) * 2) + 1;
});
const named = (...names: string[]) => ({
  sections: names.map((name) => ({ ...demoSong("short").sections[0], name })) as never,
  beatsPerBar: 4,
});

describe("lo que dice la voz en una canción", () => {
  it("lleva los números, y de los nombres solo los que hacen falta", () => {
    const speech = speechOf([{ voice, sound }], 2000, named("Coro", "Vamp", "Verso 2", "Coro"));
    expect(speech.numbers).toBe(3);
    expect(speech.names).toEqual([3, null, 4, 3]);
    expect(speech.ends).toEqual([0, 0, 0, 0, 2]);
    // Al doble de cuadros por segundo, el doble de cuadros.
    expect(speech.lead).toBe(40);
    expect(speech.words.map((word) => word.length)).toEqual(Array(5).fill(200));
    expect(speech.words.map((word) => [...new Set(word)])).toEqual([[1], [2], [3], [4], [5]]);
  });

  it("dice también la indicación de cada parte, si es de las que sabe", () => {
    const soft = { ...voice, words: { ...voice.words, suave: [650, 100] as const } };
    const song = named("Coro", "Coro", "Coro");
    const hints = ["Suave", "Segunda voz", undefined];
    const sections = (song.sections as readonly object[]).map((one, at) => ({
      ...one,
      hint: hints[at],
    }));
    const speech = speechOf([{ voice: soft, sound }], 2000, {
      ...song,
      sections: sections as never,
    });
    expect(speech.names).toEqual([3, 3, 3]);
    expect(speech.hints).toEqual([4, null, null]);
  });

  it("sin ningún nombre conocido, igual cuenta", () => {
    const speech = speechOf([{ voice, sound }], 2000, named("Vamp"));
    expect(speech).toMatchObject({ numbers: 3, names: [null] });
    expect(speech.words).toHaveLength(3);
  });

  it("un archivo que no es la voz no se usa", () => {
    expect(() => unpack(new TextEncoder().encode("<!doctype html>").buffer)).toThrow("la voz");
  });
});

describe("la voz que va con la app", () => {
  const { voice: real, sound: packed } = unpack(built("voice.pack"));
  const has = (word: string) => Object.hasOwn(real.words, word);

  it("cuenta hasta doce, y es un sonido que cualquier navegador abre", () => {
    for (let n = 1; n <= 12; n++) expect(has(String(n)), `${n}`).toBe(true);
    expect(new TextDecoder().decode(packed.slice(0, 4))).toBe("fLaC");
  });

  it("sabe decir los nombres que propone la app", () => {
    const names = [
      ...["Intro", "Verso 1", "Verso 2", "Verso 3", "Verso 4", "Pre-coro", "Coro", "Puente"],
      ...["Interludio", "Instrumental", "Espontáneo", "Final", "Click", "Pad", "Parte 1"],
    ];
    expect(names.map((name) => spokenAs(name, has))).toEqual(names.map(plainName));
    expect(spokenAs("Click y pad", has)).toBe("pad");
    expect(HINTS.map((hint) => hintAs(hint, has))).toEqual(HINTS.map(plainName));
  });
});
