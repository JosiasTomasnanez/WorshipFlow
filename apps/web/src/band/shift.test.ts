import { beforeEach, describe, expect, it, vi } from "vitest";
import { LEFT, RIGHT } from "../audio/deck";
import { change, freshMix, setClickApart, withoutSolo } from "../live/mix";
import { demoSong } from "../song/demo";
import { joined, readShift, type Shift, shifted, shiftOf } from "./shift";

const song = demoSong("short");
beforeEach(() => void vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} }));
const fresh = freshMix(song, "app", 2);

describe("lo que se movió de la mezcla", () => {
  it("es solo lo que cambió, y hecho en otro lado da lo mismo", () => {
    const louder = change({ ...fresh, master: 0.7 }, "bass", { level: 0.4, muted: true });
    const shift = shiftOf(fresh, louder) as Shift;
    expect(shift).toEqual({ master: 0.7, channels: { bass: { level: 0.4, muted: true } } });
    expect(shifted(fresh, shift)).toEqual(louder);
    expect(shiftOf(fresh, { ...fresh })).toBeNull();
  });

  it("sirve para todo lo que se puede tocar ahí: los lados, el solo y volver a oír todo", () => {
    let mix = fresh;
    for (const next of [
      setClickApart(fresh, true),
      change(setClickApart(fresh, true), "drums", { route: LEFT }),
      change(fresh, "bass", { solo: true }),
      withoutSolo(change(fresh, "bass", { solo: true })),
    ]) {
      const shift = shiftOf(mix, next);
      if (shift) mix = shifted(mix, JSON.parse(JSON.stringify(shift)));
      expect(mix).toEqual(next);
    }
  });

  it("dos seguidas son una sola, y vale lo último", () => {
    const one = { master: 1, channels: { bass: { level: 0.5, muted: true } } };
    const two = { master: 0.5, channels: { bass: { level: 0.2 }, click: { route: RIGHT } } };
    expect(joined(one, two)).toEqual({
      master: 0.5,
      channels: { bass: { level: 0.2, muted: true }, click: { route: RIGHT } },
    });
  });

  it("lo que no se entiende no se hace", () => {
    for (const odd of [null, 7, "", [], {}, { channels: 3 }]) expect(readShift(odd)).toBeNull();
    const wrong = {
      master: 9,
      channels: {
        ...{ nadie: { level: 0.5 }, constructor: { level: 0.5 }, click: null, pad: { muted: 1 } },
        bass: { level: -1, solo: "sí", route: { left: 0, right: 7 }, name: "Otro", stems: [] },
        drums: { level: Number.NaN, route: { left: "0", right: 1 } },
      },
    };
    expect(shifted(fresh, readShift(wrong) as Shift)).toEqual(fresh);
  });
});
