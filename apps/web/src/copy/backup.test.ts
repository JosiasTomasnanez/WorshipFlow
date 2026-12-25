import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Recording } from "../song/recording";
import { MOST } from "../song/setlist";
import { markOf, noted, noteSaved, split, standingText, survey } from "./backup";
import type { Copy } from "./format";
import { Brought } from "./restore";

const kept = new Map<string, string>();
beforeEach(() => {
  kept.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  });
});

const song = (id: string, title = id) =>
  ({
    ...{ id, title, credits: "", parts: [{ bar: 0, name: "Coro" }] },
    tracks: [{ id: "bajo", file: `cancion-${id}-0.flac`, name: "Bajo" }],
  }) as unknown as Recording;

describe("qué falta guardar", () => {
  const now = new Date(2026, 11, 25, 12);

  it("al principio todas, y después solo las nuevas y las que cambiaron", async () => {
    expect(noted()).toBeNull();
    const first = await survey([song("a"), song("b")], noted());
    expect(first.map(({ standing }) => standing)).toEqual(["new", "new"]);
    expect(standingText(first, null, true)).toBe("Todavía no guardaste ninguna.");
    noteSaved(first, "resto", now);

    const before = noted();
    const same = await survey([song("a"), song("b")], before);
    expect(same.map(({ standing }) => standing)).toEqual(["kept", "kept"]);
    expect(standingText(same, before, false)).toBe(
      "La última es del 25 de diciembre. Está todo guardado.",
    );
    expect(standingText(same, before, true)).toBe(
      "La última es del 25 de diciembre. Desde entonces cambiaron los repertorios o la voz guía.",
    );

    // Las que faltan van adelante.
    const later = await survey([song("a"), song("b", "Otro nombre"), song("c")], before);
    expect(later.map(({ id, standing }) => [id, standing])).toEqual([
      ...[
        ["b", "changed"],
        ["c", "new"],
        ["a", "kept"],
      ],
    ]);
    expect(standingText(later, before, true)).toBe(
      "La última es del 25 de diciembre. Desde entonces hay una canción nueva y cambió una.",
    );
  });

  it("la mezcla también cuenta, y cómo se llaman los archivos en cada equipo no", () => {
    const one = song("a");
    const moved = { ...one, tracks: one.tracks.map((track) => ({ ...track, file: "otro.flac" })) };
    expect(markOf(moved, {})).toBe(markOf(one, {}));
    expect(markOf(one, { mezcla: { bajo: 0.4 } })).not.toBe(markOf(one, {}));
  });

  it("si dejan por la mitad, lo que ya guardaron queda anotado", async () => {
    const [a, b] = await survey([song("a"), song("b")], null);
    noteSaved([a as never], "resto", now);
    expect(Object.keys(noted()?.songs ?? {})).toEqual(["a"]);
    noteSaved([b as never], "resto", now);
    expect(Object.keys(noted()?.songs ?? {})).toEqual(["a", "b"]);
  });

  it("lo anotado por otra versión, o dañado, es como no tener nada", () => {
    for (const wrong of ["{", "3", "[]", '{"when":"ayer","songs":{},"rest":""}']) {
      kept.set("respaldo", wrong);
      expect(noted()).toBeNull();
    }
    kept.set("respaldo", '{"when":1,"songs":{"a":3,"b":"x"},"rest":""}');
    expect(noted()?.songs).toEqual({ b: "x" });
  });
});

describe("en cuántos archivos va", () => {
  const sizes = (...sizes: number[]) => split(sizes.map((size) => ({ size }))).map((p) => p.length);
  const MEGA = 1_000_000;

  it("de hasta un giga cada uno, y una canción nunca se parte", () => {
    expect(sizes()).toEqual([0]);
    expect(sizes(300 * MEGA)).toEqual([1]);
    expect(sizes(...Array(10).fill(300 * MEGA))).toEqual([3, 3, 3, 1]);
    expect(sizes(100 * MEGA, 1500 * MEGA, 100 * MEGA)).toEqual([1, 1, 1]);
  });

  it("con canciones muy chicas, no más de las que entran en una lista", () => {
    expect(sizes(...Array(MOST + 5).fill(MEGA))).toEqual([MOST, 5]);
  });
});

describe("dos copias con la misma canción", () => {
  const copy = (made: number | undefined, ...ids: string[]): Copy => ({
    songs: ids.map((id) => ({ recording: song(id), files: [], outlines: [], own: {} })),
    setlists: [],
    ...(made !== undefined && { made }),
  });
  const left = (brought: Brought, one: Copy) =>
    brought.rest(one).songs.map(({ recording }) => recording.id);

  it("se usa la más nueva, en cualquier orden que las elijan", () => {
    const brought = new Brought();
    const [old, recent] = [copy(100, "a", "b"), copy(200, "a")];
    expect(left(brought, recent)).toEqual(["a"]);
    expect(brought.older("a", recent)).toBe(false);
    brought.note("a", recent);
    // La vieja solo trae lo que faltaba.
    expect(left(brought, old)).toEqual(["b"]);

    const other = new Brought();
    other.note("a", old);
    expect(left(other, recent)).toEqual(["a"]);
    // Y no hay nada que preguntar: la que está la acaban de traer.
    expect(other.older("a", recent)).toBe(true);
  });

  it("con las de antes, que no dicen de cuándo son, se pregunta como siempre", () => {
    const brought = new Brought();
    brought.note("a", copy(undefined, "a"));
    expect(left(brought, copy(undefined, "a"))).toEqual(["a"]);
    expect(brought.older("a", copy(undefined, "a"))).toBe(false);
  });
});
