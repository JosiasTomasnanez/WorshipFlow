import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { remember } from "../ui/memory";
import { demoSong } from "./demo";
import { forgetNotes, noted, savedNotes, saveNotes, withNote } from "./notes";

const song = demoSong("full");

describe("las notas de cada uno", () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => kept.set(key, value),
      removeItem: (key: string) => kept.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("lo que se anota en un coro está en todos los coros, y en nada más", () => {
    const shown = noted(song, withNote({}, "Coro", "arpegio"));
    const written = shown.sections.filter(({ note }) => note === "arpegio");
    expect(written.length).toBe(song.sections.filter(({ name }) => name === "Coro").length);
    expect(written.length).toBeGreaterThan(1);
    expect(shown.sections.find(({ name }) => name === "Verso 1")?.note).toBeUndefined();
    // Una parte puede llamarse como cualquier cosa.
    const odd = { ...song, sections: song.sections.map((one) => ({ ...one, name: "toString" })) };
    expect(noted(odd, { Coro: "arpegio" }).sections[0]?.note).toBeUndefined();
    expect(noted(song, {})).toBe(song);
  });

  it("quedan en este equipo hasta que se borran, y lo que no se entiende no se muestra", () => {
    saveNotes(song.id, withNote({ Intro: "suave" }, "Coro", "arpegio"));
    expect(savedNotes(song.id)).toEqual({ Intro: "suave", Coro: "arpegio" });
    saveNotes(song.id, withNote(withNote(savedNotes(song.id), "Coro", ""), "Intro", ""));
    expect(savedNotes(song.id)).toEqual({});
    remember(`mis notas ${song.id}`, { Intro: 4, Coro: "x".repeat(500), Final: "fuerte" });
    expect(savedNotes(song.id)).toEqual({ Final: "fuerte" });
    forgetNotes(song.id);
    expect(savedNotes(song.id)).toEqual({});
  });
});
