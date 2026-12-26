import { beforeAll, describe, expect, it, vi } from "vitest";
import { callFor, keyFor, SHORTCUTS, songFor } from "./keys";
import { DEEDS } from "./pedals";

/** Alcanza con saber adentro de qué está: acá no hay un navegador. */
class Box {
  readonly inside: string;
  constructor(inside: string) {
    this.inside = inside;
  }
  closest(selector: string) {
    return selector.split(", ").includes(this.inside) ? this : null;
  }
}

const press = (key: string, inside = "main", held = {}) => {
  const own = keyFor({ key, target: new Box(inside), ...held } as unknown as KeyboardEvent);
  const call = own && callFor(own, []);
  return call && DEEDS[call.deed].does;
};

beforeAll(() => {
  vi.stubGlobal("Element", Box);
});

describe("las teclas", () => {
  it("son las que ya conoce quien viene de Playback", () => {
    expect([" ", "l", "i", "f"].map((key) => press(key))).toEqual([
      "Tocar o pausar",
      "Una vez más",
      "Repetir, y dejar de repetir",
      "Bajar o subir la banda",
    ]);
    // Con las mayúsculas puestas también.
    expect(press("L")).toBe("Una vez más");
  });

  it("incluyen las que mandan los pedales de pasar páginas", () => {
    expect([press("PageDown"), press("ArrowDown")]).toEqual(
      Array(2).fill("Empezar, y después siguiente ya"),
    );
    expect([press("PageUp"), press("ArrowUp")]).toEqual(
      Array(2).fill("Repetir, y dejar de repetir"),
    );
  });

  it("no se pisan entre sí", () => {
    const keys = SHORTCUTS.flatMap((shortcut) => shortcut.keys);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("en un repertorio pasan de una canción a otra, también como en Playback", () => {
    const list = { next: 3, previous: 1 };
    expect(songFor("ArrowRight", true, list)).toBe(3);
    expect(songFor("ArrowLeft", true, list)).toBe(1);
    // Sin mayúscula son de una parte a otra.
    expect(songFor("ArrowRight", false, list)).toBeUndefined();
    expect(songFor("1", false, list)).toBe(0);
    expect(songFor("9", false, list)).toBe(8);
    expect(songFor("0", false, list)).toBeUndefined();
    // En la última no hay a dónde ir, y tampoco tiene que hacer otra cosa.
    expect(songFor("ArrowRight", true, { next: null, previous: 1 })).toBeNull();
  });

  it("no le roban nada al navegador ni al control que se está usando", () => {
    expect(press("f", "main", { ctrlKey: true })).toBeNull();
    expect(press("l", "main", { metaKey: true })).toBeNull();
    expect(press("ArrowRight", "[role=slider]")).toBeNull();
    expect(press("i", "input")).toBeNull();
    // El espacio aprieta el botón elegido; las demás teclas no, y siguen andando.
    expect(press(" ", "button")).toBeNull();
    expect(press("l", "button")).toBe("Una vez más");
  });
});
