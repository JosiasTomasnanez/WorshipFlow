import { beforeEach, describe, expect, it, vi } from "vitest";
import { HYMN } from "./demo";
import {
  rehearsalOf,
  savedMine,
  savedPace,
  savedSlowed,
  saveMine,
  savePace,
  slower,
  songIn,
} from "./rehearsal";

const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  });
});

describe("más lento", () => {
  it("cambia el tempo y no el tono", () => {
    expect(slower({ shift: -2, speed: 1 }, 0.8)).toEqual({ shift: -2, speed: 0.8 });
    expect(slower({ shift: 0, speed: 1.1 }, 0.9)).toEqual({ shift: 0, speed: 0.99 });
    expect(slower({ shift: 1, speed: 1.05 }, 1)).toEqual({ shift: 1, speed: 1.05 });
  });

  it("no pide más lento de lo que se puede hacer", () => {
    expect(slower({ shift: 0, speed: 0.8 }, 0.7).speed).toBe(0.6);
  });
});

describe("lo que se guarda de un ensayo", () => {
  const manner = { shift: 0, speed: 0.8 };

  it("lo que toca uno vale para todas las canciones", () => {
    expect(savedMine()).toEqual({ kinds: [], share: "none" });
    saveMine({ kinds: ["bass"], share: "low" });
    savePace("una", 0.8, manner);
    expect(savedMine()).toEqual({ kinds: ["bass"], share: "low" });
    expect([savedPace("una"), savedPace("otra")]).toEqual([0.8, 1]);
  });

  it("quedan las tres últimas más lentas: cada una ocupa como la canción", () => {
    for (const song of ["a", "b", "c", "d", "b"]) savePace(song, 0.8, manner);
    expect(savedSlowed().map(({ song }) => song)).toEqual(["b", "d", "c"]);
    savePace("d", 1, manner);
    expect(savedSlowed().map(({ song }) => song)).toEqual(["b", "c"]);
  });

  it("si está roto se empieza de cero", () => {
    kept.set("ensayo", JSON.stringify({ kinds: 3, share: "fuerte", slowed: [{ song: 1 }, null] }));
    expect(savedMine()).toEqual({ kinds: [], share: "none" });
    expect(savedSlowed()).toEqual([]);
  });
});

it("la dirección dice cuál es, y de qué repertorio", () => {
  expect(rehearsalOf("1a2b")).toBe("#ensayar/1a2b");
  expect(rehearsalOf("1a2b", "3c")).toBe("#ensayar/1a2b/repertorio/3c");
  const [, address = ""] = rehearsalOf(HYMN).split("/");
  expect(songIn(address)).toBe(HYMN);
});
