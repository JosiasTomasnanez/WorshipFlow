import { beforeEach, describe, expect, it, vi } from "vitest";
import { LEFT, RIGHT, STEREO } from "../audio/deck";
import { demoSong } from "../song/demo";
import {
  arrange,
  type Channel,
  change,
  freshMix,
  isArranged,
  isGuide,
  levels,
  type Mix,
  savedMix,
  saveMix,
  sides,
  toggleSide,
} from "./mix";

const song = demoSong("full");
const fresh = freshMix(song);
const count = song.stems.length;
const [bass, piano] = ["bass", "piano"].map((id) => song.stems.findIndex((s) => s.id === id));
const drums = song.stems.flatMap((stem, index) => (stem.kind === "drums" ? [index] : []));
const find = (mix: Mix, id: string) =>
  [...mix.groups, ...mix.tracks].find((channel) => channel.id === id) as Channel;
const gains = (mix: Mix) => levels(mix, count).stems.map((stem) => stem.gain);
/** Las pistas que se oyen. */
const heard = (mix: Mix) => gains(mix).flatMap((gain, stem) => (gain > 0 ? [stem] : []));

describe("la mezcla de fábrica", () => {
  it("tiene el click, el pad, las familias y cada pista", () => {
    expect(fresh.groups.map((group) => group.name)).toEqual([
      "Click",
      "Pad",
      "Batería",
      "Bajo",
      "Guitarras",
      "Teclas",
      "Cuerdas",
      "Coros",
    ]);
    expect(fresh.tracks).toHaveLength(count - 1);
  });

  it("calla el click grabado y deja el resto como se grabó", () => {
    expect(gains(fresh)).toEqual(song.stems.map((stem) => (stem.kind === "click" ? 0 : 1)));
    expect(levels(fresh, count).click).toEqual({ gain: 0.85 ** 2, route: STEREO });
  });

  it("junta en «Otros» lo que no conoce", () => {
    const stems = [{ id: "kazoo", name: "Kazoo", kind: "quién sabe" }];
    expect(freshMix({ ...song, stems }).groups.at(-1)).toMatchObject({ name: "Otros", stems: [0] });
  });
});

describe("las perillas", () => {
  it("la de una familia y la de la pista se multiplican", () => {
    const mix = change(change(fresh, "bass", { level: 0.5 }), "stem:bass", { level: 0.5 });
    expect(gains(mix)[bass as number]).toBeCloseTo(0.5 ** 4);
  });

  it("la general también le llega al pad", () => {
    const { master, pad } = levels({ ...fresh, master: 0.5 }, count);
    expect(master).toBeCloseTo(0.25);
    expect(pad.gain).toBeCloseTo(0.25 * 0.85 ** 2);
  });

  it("callar una familia calla sus pistas y nada más", () => {
    const mix = change(fresh, "drums", { muted: true });
    expect(heard(fresh).filter((stem) => !heard(mix).includes(stem))).toEqual(drums);
  });

  it("dejar una pista sola calla a las demás, pero no al click", () => {
    const mix = change(fresh, "stem:piano", { solo: true });
    expect(heard(mix)).toEqual([piano]);
    expect(levels(mix, count).pad.gain).toBe(0);
    expect(levels(mix, count).click.gain).toBeGreaterThan(0);
  });

  it("dejar sola una familia deja todas sus pistas, menos la que se calló aparte", () => {
    const [first] = drums as [number];
    const mix = change(fresh, "drums", { solo: true });
    expect(heard(mix)).toEqual(drums);
    const without = change(mix, `stem:${song.stems[first]?.id}`, { muted: true });
    expect(heard(without)).toEqual(drums.slice(1));
  });

  it("la voz guía orienta a los músicos: el solo de otra no la calla", () => {
    const guided = { ...song, stems: [...song.stems, { id: "voz", name: "Voz", kind: "guide" }] };
    const mix = change(freshMix(guided), "bass", { solo: true });
    expect(isGuide("guide")).toBe(true);
    expect(levels(mix, count + 1).stems[count]?.gain).toBe(1);
  });
});

describe("los lados", () => {
  it("nunca quedan los dos apagados", () => {
    expect(toggleSide(STEREO, "left")).toEqual(RIGHT);
    expect(toggleSide(STEREO, "right")).toEqual(LEFT);
    expect(toggleSide(LEFT, "right")).toEqual(STEREO);
    expect(toggleSide(LEFT, "left")).toEqual(RIGHT);
    expect(toggleSide(RIGHT, "right")).toEqual(LEFT);
  });

  it("el de una familia es el de todas sus pistas", () => {
    const mix = change(fresh, "drums", { route: LEFT });
    expect(levels(mix, count).stems.map((stem) => stem.route)).toEqual(
      song.stems.map((stem) => (stem.kind === "drums" ? LEFT : STEREO)),
    );
  });

  it("si las pistas de una familia van para el mismo lado, la familia también", () => {
    const tracks = drums.map((stem) => `stem:${song.stems[stem]?.id}`);
    const some = change(fresh, tracks[0] as string, { route: LEFT });
    expect(sides(find(some, "drums"))).toEqual({ left: true, right: true });
    const all = tracks.reduce((mix, id) => change(mix, id, { route: LEFT }), fresh);
    expect(find(all, "drums").route).toEqual(LEFT);
  });

  it("se reparte todo de una vez, y se sabe si está repartido", () => {
    const apart = (id: string) => (isGuide(id) ? LEFT : RIGHT);
    expect(isArranged(fresh, apart)).toBe(false);
    const mix = arrange(fresh, apart);
    expect(isArranged(mix, apart)).toBe(true);
    const { click, pad, stems } = levels(mix, count);
    expect([click.route, pad.route]).toEqual([LEFT, RIGHT]);
    expect(stems.filter((_, stem) => stem !== 0).every((stem) => stem.route === RIGHT)).toBe(true);
    expect(isArranged(change(mix, "stem:piano", { route: STEREO }), apart)).toBe(false);
  });
});

describe("la mezcla guardada", () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    });
  });

  it("vuelve igual, menos lo que estaba solo", () => {
    const quiet = change(fresh, "drums", { level: 0.4, muted: true, route: LEFT });
    saveMix({ ...change(quiet, "bass", { solo: true }), master: 0.9 });
    expect(savedMix(song)).toEqual({ ...quiet, master: 0.9 });
  });

  it("si no hay nada o no se entiende, es la de fábrica", () => {
    expect(savedMix(song)).toEqual(fresh);
    for (const broken of ["no es json", "7", '{"channels":3}', '{"channels":{"bass":[]}}']) {
      store.set("mezcla", broken);
      expect(savedMix(song)).toEqual(fresh);
    }
    const strange = { level: 40, muted: "no", route: [7, 7] };
    store.set("mezcla", JSON.stringify({ master: -1, channels: { bass: strange } }));
    expect(savedMix(song)).toEqual(fresh);
  });

  it("con el almacenamiento bloqueado se toca igual", () => {
    const blocked = () => {
      throw new Error("bloqueado");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked });
    saveMix(fresh);
    expect(savedMix(song)).toEqual(fresh);
  });
});
