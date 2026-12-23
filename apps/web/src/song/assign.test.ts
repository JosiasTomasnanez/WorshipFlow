import { describe, expect, it } from "vitest";
import { assign, type Piece } from "./assign";
import { isUnnamed } from "./suggest";

const places = (...parts: [name: string, bars: number][]) =>
  parts.map(([name, bars]) => ({ name, bars, unnamed: isUnnamed(name) }));

/** `verso 1:4` son cuatro renglones, y `intro:0` solo acordes. El orden es el de la letra. */
function letter(text: string) {
  const pieces: Piece[] = [];
  const keys: string[] = [];
  const sequence = text.split(", ").map((one) => {
    if (keys.includes(one)) return keys.indexOf(one);
    const [label = "", lines] = one.split(":");
    pieces.push({ label: label.startsWith("#") ? null : label, lines: Number(lines) });
    return keys.push(one) - 1;
  });
  return { pieces, keys, sequence };
}

const result = (
  parts: ReturnType<typeof places>,
  text: string,
  chosen: Record<number, string | null> = {},
) => {
  const { pieces, keys, sequence } = letter(text);
  const picks = new Map(
    Object.entries(chosen).map(([part, one]) => [Number(part), one && keys.indexOf(one)] as const),
  ) as Map<number, number | null>;
  // La voz les pone letras; el oído, números.
  const announced = parts.some(({ name }) => /^Parte [A-Z]$/.test(name));
  return assign(parts, pieces, { sequence, chosen: picks, announced })
    .map((one) => (one === null ? "-" : keys[one]?.split(":")[0]))
    .join(" ");
};

/** La forma de casi todas, como la corta la voz guía sin que nadie le haya puesto nombre a nada. */
const HYMN = places(
  ["Parte A", 4],
  ["Parte B", 8],
  ["Parte C", 8],
  ["Parte D", 4],
  ["Parte E", 8],
  ["Parte C", 8],
  ["Parte C", 8],
  ["Parte F", 3],
);
const WRITTEN = "verso 1:4, coro:5, verso 2:4, coro:5";

describe("sin nombres en las partes", () => {
  it("saltea la introducción, el interludio y el final, y repite el coro", () => {
    expect(result(HYMN, WRITTEN)).toBe("- verso 1 coro - verso 2 coro coro -");
  });

  it("usa los acordes de la introducción si están", () => {
    expect(result(HYMN, `intro:0, ${WRITTEN}`)).toBe("intro verso 1 coro - verso 2 coro coro -");
  });

  it("aunque el coro esté escrito una sola vez", () => {
    expect(result(HYMN, "verso 1:4, coro:5, verso 2:4")).toBe(
      "- verso 1 coro - verso 2 coro coro -",
    );
    expect(result(HYMN, "verso 1:4, verso 2:4, coro:5")).toBe(
      "- verso 1 coro - verso 2 coro coro -",
    );
  });

  it("sin títulos en la letra, por el orden y las repeticiones", () => {
    expect(result(HYMN, "#1:4, #2:5, #3:4, #2:5")).toBe("- #1 #2 - #3 #2 #2 -");
    expect(result(HYMN, "#1:4, #2:5, #3:4")).toBe("- #1 #2 - #3 #2 #2 -");
  });

  it("cortada de oído, sin saber cuáles son iguales", () => {
    const heard = HYMN.map((place, index) => ({ ...place, name: `Parte ${index + 1}` }));
    expect(result(heard, WRITTEN)).toBe("- verso 1 coro - verso 2 coro coro -");
  });

  it("la voz dice solo «verso», y cada uno tiene su letra", () => {
    const parts = places(
      ["Parte A", 4],
      ["Parte B", 8],
      ["Parte B", 8],
      ["Parte C", 8],
      ["Parte B", 8],
      ["Parte C", 8],
      ["Parte D", 8],
      ["Parte C", 8],
    );
    const text = "verso 1:4, verso 2:4, coro:4, verso 3:4, coro:4, puente:4, coro:4";
    expect(result(parts, text)).toBe("- verso 1 verso 2 coro verso 3 coro puente coro");
  });
});

describe("con algunos nombres puestos", () => {
  it("lo que tiene nombre ordena a lo demás", () => {
    const parts = HYMN.map((place) =>
      place.name === "Parte C" ? { ...place, name: "Coro", unnamed: false } : place,
    );
    expect(result(parts, WRITTEN)).toBe("- verso 1 coro - verso 2 coro coro -");
  });

  it("cada nombre toma lo suyo, aunque la letra esté en otro orden", () => {
    const parts = places(
      ["Intro", 4],
      ["Verso 1", 8],
      ["Pre-coro", 4],
      ["Coro", 8],
      ["Verso 2", 8],
      ["Pre-coro", 4],
      ["Coro", 8],
      ["Puente", 8],
      ["Puente", 8],
      ["Coro", 8],
      ["Final", 4],
    );
    expect(result(parts, "coro:4, verso 2:4, verso 1:4, puente:4, pre coro:2")).toBe(
      "- verso 1 pre coro coro verso 2 pre coro coro puente puente coro -",
    );
  });

  it("no pone en un puente la letra de otra cosa", () => {
    const parts = places(["Verso 1", 8], ["Coro", 8], ["Puente", 8], ["Coro", 8]);
    expect(result(parts, "verso 1:4, coro:4, verso 2:4, coro:4")).toBe("verso 1 coro - coro");
  });

  it("un verso que no está escrito queda vacío o repite otro, pero no toma el coro", () => {
    const parts = places(["Verso 1", 8], ["Verso 2", 8], ["Coro", 8]);
    expect(result(parts, "verso 1:4, coro:4")).toBe("verso 1 - coro");
  });

  it("sin títulos, un coro es siempre el mismo pedazo", () => {
    const parts = places(["Intro", 4], ["Verso", 8], ["Coro", 8], ["Verso", 8], ["Coro", 8]);
    expect(result(parts, "#1:4, #2:4, #3:4")).toBe("- #1 #2 #3 #2");
  });
});

describe("lo que se elige a mano", () => {
  it("vale, y lo demás se acomoda alrededor", () => {
    expect(result(HYMN, WRITTEN, { 3: "verso 2:4" })).toMatch(/^- verso 1 coro verso 2 /);
    expect(result(HYMN, WRITTEN, { 1: null })).toMatch(/^\S+( 1)? - coro/);
    expect(result(HYMN, WRITTEN, { 6: null })).toBe("- verso 1 coro - verso 2 coro - -");
  });

  it("decir cuál es el coro una vez alcanza para todas las que se llaman igual", () => {
    expect(result(HYMN, "#1:4, #2:4, #3:4, #4:4", { 2: "#2:4" })).toBe("- #1 #2 #3 #4 #2 #2 -");
    expect(result(HYMN, "#1:4, #2:4, #3:4", { 2: "#3:4" })).toMatch(/^- \S+ #3 \S+ \S+ #3 #3 -$/);
  });
});

describe("cosas raras", () => {
  it("sin partes o sin letra no hay nada que repartir", () => {
    const nothing = { chosen: new Map(), announced: false };
    expect(assign([], [{ label: null, lines: 1 }], { ...nothing, sequence: [0] })).toEqual([]);
    expect(assign(HYMN, [], { ...nothing, sequence: [] })).toEqual(HYMN.map(() => null));
  });

  it("más letra que partes: usa la que mejor cierra y no se rompe", () => {
    const parts = places(["Parte 1", 8], ["Parte 2", 8]);
    expect(result(parts, "verso 1:4, coro:4, verso 2:4, coro:4, puente:4, coro:4")).toBe(
      "verso 1 coro",
    );
  });

  it("con la canción más larga que se puede armar tarda poco", () => {
    const parts = places(
      ...Array.from({ length: 40 }, (_, index): [string, number] => [
        `Parte ${"ABCDEFGH"[index % 8]}`,
        4 + (index % 3) * 4,
      ]),
    );
    const text = Array.from({ length: 24 }, (_, index) => `verso ${index + 1}:${2 + (index % 5)}`);
    const start = performance.now();
    result(parts, text.join(", "));
    expect(performance.now() - start).toBeLessThan(1500);
  });
});
