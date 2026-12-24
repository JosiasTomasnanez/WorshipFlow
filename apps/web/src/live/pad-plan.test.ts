import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetPadPlan, NO_PAD, savedPadPlan, savePadPlan } from "./pad-plan";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => store.set(key, value),
  removeItem: (key: string) => store.delete(key),
});
beforeEach(() => store.clear());

const song = { id: "una" };

describe("qué hace el pad en cada canción", () => {
  it("sin haber elegido nada, espera a que lo prendan", () => {
    expect(savedPadPlan(song)).toEqual(NO_PAD);
  });

  it("lo elegido vale solo para esa canción", () => {
    savePadPlan(song, { along: true, after: false });
    expect(savedPadPlan(song)).toEqual({ along: true, after: false });
    expect(savedPadPlan({ id: "otra" })).toEqual(NO_PAD);
  });

  it("volver atrás, o borrar la canción, no deja nada guardado", () => {
    savePadPlan(song, { along: true, after: true });
    savePadPlan(song, NO_PAD);
    expect(store.size).toBe(0);
    savePadPlan(song, { along: false, after: true });
    forgetPadPlan("una");
    expect(store.size).toBe(0);
  });

  it("si lo guardado no se entiende, no prende nada", () => {
    for (const odd of ['"sí"', "[1]", '{"along":1,"after":"no"}', "{roto"]) {
      store.set("pad una", odd);
      expect(savedPadPlan(song)).toEqual(NO_PAD);
    }
  });
});
