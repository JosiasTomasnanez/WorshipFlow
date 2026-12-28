import { describe, expect, it } from "vitest";
import { wordingOf } from "./names";
import { bound, ownFor, RATE, toInt16, wanted } from "./own";
import { LEAD } from "./settle";
import { type Speaker, speechOf } from "./speech";

const names = (words: readonly { name: string }[]) => words.map(({ name }) => name);
const song = (beatsPerBar: number, ...parts: string[]) => ({ parts, beatsPerBar });

describe("qué hay que grabar", () => {
  it("los nombres que se dicen igual son una sola palabra", () => {
    const keys = ["Último coro", "CORO", " coro  final", "Chorus"].map((name) => wordingOf(name));
    expect(new Set(keys.map((one) => one?.key))).toEqual(new Set(["coro"]));
    expect(wordingOf("espontaneo")).toEqual({ key: "espontaneo", name: "Espontáneo", known: true });
    expect(wordingOf("Verso II")).toMatchObject({ key: "verso 2", name: "Verso 2" });
  });

  it("los que la voz de la app no conoce se dicen tal cual", () => {
    expect(wordingOf("Vamp  de Ana")).toEqual({
      key: "vamp de ana",
      name: "Vamp de Ana",
      known: false,
    });
    expect(wordingOf("  ")).toBeNull();
  });

  it("primero lo que más se usa, y después lo de siempre", () => {
    const { numbers, used, others } = wanted([
      song(4, "Intro", "Coro", "Coro", "Vamp"),
      song(3, "Verso 1", "Coro"),
      song(6, "Coro", "Verso 1"),
    ]);
    expect(names(numbers)).toEqual(["Uno", "Dos", "Tres", "Cuatro", "Cinco", "Seis"]);
    expect(names(used)).toEqual(["Coro", "Verso 1", "Intro", "Vamp"]);
    expect(names(others)).toContain("Puente");
    expect(names(others)).not.toContain("Coro");
  });

  it("sin canciones propone los nombres de siempre", () => {
    const { numbers, used, others } = wanted([]);
    expect([numbers.length, used.length]).toEqual([4, 0]);
    expect(names(others)).toContain("Coro");
  });
});

/** Cada palabra suena a un nivel distinto: así se sabe cuál se dijo. */
const word = (id: string, level: number, length = 240) => ({
  id,
  samples: toInt16(new Float32Array(length).fill(level)),
});
/** Lo que haría el navegador con ese sonido, a la misma frecuencia. */
const opened = (words: Parameters<typeof bound>[0]): Speaker => {
  const { voice, sound } = bound(words);
  const samples = new Int16Array(sound, 44);
  return { voice, sound: Float32Array.from(samples, (one) => one / 32_767) };
};

describe("la voz del equipo y la de la app, juntas", () => {
  const own = opened([word("1", 0.1), word("2", 0.2), word("coro", 0.3, 480), word("vamp", 0.4)]);
  const app = opened([
    ...[1, 2, 3, 4].map((n) => word(String(n), -0.1 * n)),
    ...[word("coro", -0.5), word("coro 2", -0.6), word("verso 1", -0.7)],
  ]);
  const sections = (...names: string[]) => ({ sections: names.map((name) => ({ name })) as never });
  const levels = (names: string[], speakers: [Speaker, ...Speaker[]] = [own, app]) => {
    const speech = speechOf(speakers, RATE, { ...sections(...names), beatsPerBar: 4 });
    const level = (at: number | null) =>
      at === null ? null : Math.round((speech.words[at]?.[0] as number) * 10) / 10;
    return {
      ...speech,
      count: speech.words.slice(0, speech.numbers).map((_, at) => level(at)),
      said: speech.names.map(level),
    };
  };

  it("lo grabado va primero, y lo que falta lo dice la app", () => {
    const { count, said, lead } = levels(["Coro", "Vamp", "Verso 1", "Rap"]);
    expect(count).toEqual([0.1, 0.2, -0.3, -0.4]);
    expect(said).toEqual([0.3, 0.4, -0.7, null]);
    expect(lead).toBe(LEAD * RATE);
  });

  it("es mejor decir cuál es que decirlo con la misma voz", () => {
    expect(levels(["Coro 2", "Coro 3"]).said).toEqual([-0.6, 0.3]);
  });

  it("sin internet para traer la de la app, alcanza con la propia", () => {
    const { count, said } = levels(["Coro 2", "Verso 1"], [own]);
    expect([count, said]).toEqual([
      [0.1, 0.2],
      [0.3, null],
    ]);
  });

  it("cada palabra llega entera y sin correrse", () => {
    const { words, names } = levels(["Coro"]);
    expect(words[names[0] as number]).toHaveLength(480);
    expect(new TextDecoder().decode(bound([word("1", 0.1)]).sound.slice(0, 4))).toBe("RIFF");
  });

  it("no confunde un nombre con las palabras de adentro de JavaScript", () => {
    expect(ownFor("constructor", (one) => Object.hasOwn(own.voice.words, one))).toBeNull();
    expect(levels(["constructor", "toString"]).said).toEqual([null, null]);
  });
});
