import { describe, expect, it, vi } from "vitest";
import type { About } from "../setlist/about";
import { finds, savedSort, saveSort, sorted } from "./find";

const about = (title: string, key: string, tempo: number) =>
  ({ title, credits: "Himno", key, tempo, themes: ["Santa Cena"] }) as unknown as About;

describe("buscar una canción", () => {
  const song = about("Cuán Grande Es Él", "Bb", 72);

  it("sin acentos ni mayúsculas, con las palabras en cualquier orden", () => {
    for (const text of ["cuan", "GRANDE cuan", "  es  el ", "himno", "gran him", "cena", ""]) {
      expect(finds(text)(song), text).toBe(true);
    }
    for (const text of ["cuando", "grande otro"]) expect(finds(text)(song), text).toBe(false);
  });

  it("también por el tono, como lo escriba cada uno, y por el tempo", () => {
    for (const text of ["bb", "Sib", "72", "grande bb 72"]) {
      expect(finds(text)(song), text).toBe(true);
    }
    const minor = about("Otra", "F#m", 120);
    for (const text of ["f#m", "fa#m", "FA#M 120"]) expect(finds(text)(minor), text).toBe(true);
  });

  it("de esos dos, solo si son enteros", () => {
    for (const text of ["b", "7", "si"]) expect(finds(text)(song), text).toBe(false);
  });
});

describe("acomodar la lista", () => {
  const songs = [
    ["a", about("Alabaré", "G", 120)],
    ["b", about("Bendito", "", 72)],
    ["c", about("Castillo", "Dm", 90)],
    ["d", about("Dios es fiel", "D", 72)],
    ["e", about("En la cruz", "Db", 84)],
  ] as const;
  const last = new Map([
    ["a", "2026-12-20"],
    ["c", "2025-12-28"],
    ["d", "2026-11-01"],
  ]);
  const ids = (sort: Parameters<typeof sorted>[1]) =>
    sorted(songs, sort, last)
      .map(([id]) => id)
      .join("");

  it("por nombre queda como viene", () => {
    expect(ids("name")).toBe("abcde");
  });

  it("por tono va de Do a Si, el menor al lado de su mayor y las que no tienen, al final", () => {
    expect(ids("key")).toBe("edcab");
  });

  it("por tempo, de lentas a rápidas, y las que empatan por nombre", () => {
    expect(ids("tempo")).toBe("bdeca");
  });

  it("por la última vez, primero las que nunca fueron y después la que hace más", () => {
    expect(ids("last")).toBe("becda");
  });

  it("se acuerda de cómo la dejaron, y lo que no entiende no molesta", () => {
    const memory = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
    });
    expect(savedSort()).toBe("name");
    saveSort("last");
    expect(savedSort()).toBe("last");
    memory.set("lista", '"por color"');
    expect(savedSort()).toBe("name");
    vi.unstubAllGlobals();
  });
});
