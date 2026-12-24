import { beforeEach, describe, expect, it, vi } from "vitest";
import { LEFT, RIGHT, STEREO } from "../audio/deck";
import { demoSong } from "../song/demo";
import {
  alone,
  arrange,
  heard as audible,
  type Channel,
  change,
  forgetMix,
  freshMix,
  guidesApart,
  isArranged,
  isClickApart,
  isGuide,
  isHushed,
  LOUDEST,
  levels,
  type Mix,
  nudgeClick,
  resetLevels,
  savedMix,
  saveMix,
  setClickApart,
  sides,
  toggleSide,
  withoutSolo,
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
    expect(master).toEqual({ band: 0.25, guides: 0.25 });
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

describe("el click más fuerte o más bajo, de un toque", () => {
  const level = (mix: Mix) => find(mix, "click").level;

  it("va de a pasos, y no se pasa de las puntas", () => {
    expect(level(nudgeClick(fresh, 1))).toBe(0.95);
    expect(level(nudgeClick(fresh, -1))).toBe(0.75);
    const many = (by: 1 | -1) =>
      Array.from({ length: 20 }).reduce<Mix>((mix) => nudgeClick(mix, by), fresh);
    expect([level(many(1)), level(many(-1))]).toEqual([LOUDEST, 0]);
  });

  it("si estaba callado, para arriba vuelve como estaba y para abajo no hace nada", () => {
    const muted = change(fresh, "click", { muted: true });
    expect(find(nudgeClick(muted, 1), "click")).toMatchObject({ muted: false, level: 0.85 });
    expect(nudgeClick(muted, -1)).toBe(muted);
  });
});

describe("el volumen general y el click", () => {
  const guides = (mix: Mix) => levels({ ...mix, master: 0.5 }, count).master.guides;

  it("si el click va solo por su lado, no lo baja", () => {
    expect(guides(fresh)).toBe(0.25);
    expect(guides(setClickApart(fresh, true))).toBe(1);
    // Al revés también: lo que importa es que por ese lado no salga nada más.
    const swapped = arrange(fresh, (id) => (id === "click" ? RIGHT : LEFT));
    expect(guides(swapped)).toBe(1);
  });

  it("si por ese lado sale algo más, sí: es el volumen de los parlantes", () => {
    const apart = setClickApart(fresh, true);
    for (const id of ["pad", "bass", "stem:piano"]) {
      expect(guidesApart(change(apart, id, { route: STEREO })), id).toBe(false);
    }
    expect(guidesApart(change(apart, "click", { route: STEREO }))).toBe(false);
  });

  it("la voz guía cuenta como el click, venga de la familia o de la pista", () => {
    const guided = { ...song, stems: [...song.stems, { id: "voz", name: "Voz", kind: "guide" }] };
    const apart = setClickApart(freshMix(guided), true);
    expect(guidesApart(apart)).toBe(true);
    expect(guidesApart(change(apart, "stem:voz", { route: RIGHT }))).toBe(false);
  });
});

describe("lo que no se oye", () => {
  const state = (mix: Mix, id: string) => audible(levels(mix, count), find(mix, id));

  it("se sabe aunque lo calle otra perilla", () => {
    expect([state(fresh, "drums"), state(fresh, "pad"), state(fresh, "stem:bass")]).toEqual([
      "all",
      "all",
      "all",
    ]);
    const solo = change(fresh, "stem:piano", { solo: true });
    expect([state(solo, "drums"), state(solo, "pad"), state(solo, "stem:bass")]).toEqual([
      "none",
      "none",
      "none",
    ]);
    expect([state(solo, "click"), state(solo, "stem:piano")]).toEqual(["all", "all"]);
    // La familia del piano tiene otras pistas, que se callaron.
    expect(state(solo, "keys")).toBe("some");
    const muted = change(fresh, "drums", { muted: true });
    for (const stem of drums) expect(state(muted, `stem:${song.stems[stem]?.id}`)).toBe("none");
  });

  it("se avisa en la solapa: algo callado, algo solo o una perilla abajo de todo", () => {
    expect(isHushed(fresh)).toBe(false);
    expect(isHushed(change(fresh, "drums", { level: 0.2, route: LEFT }))).toBe(false);
    expect(isHushed(change(fresh, "drums", { muted: true }))).toBe(true);
    expect(isHushed(change(fresh, "stem:bass", { solo: true }))).toBe(true);
    expect(isHushed(change(fresh, "pad", { level: 0 }))).toBe(true);
    expect(isHushed({ ...fresh, master: 0 })).toBe(true);
  });

  it("de un toque se vuelve a oír todo", () => {
    const quiet = change(fresh, "drums", { muted: true });
    const solo = change(change(quiet, "stem:piano", { solo: true }), "bass", { solo: true });
    expect(alone(solo).map(({ id }) => id)).toEqual(["bass", "stem:piano"]);
    // Lo que se había callado a propósito sigue callado.
    expect(withoutSolo(solo)).toEqual(quiet);
  });

  it("en un rescate el pad suena igual", () => {
    const rescue = (mix: Mix) => levels(mix, count, true).pad.gain;
    expect(rescue(change(fresh, "pad", { muted: true }))).toBeCloseTo(0.85 ** 2);
    expect(rescue(change(fresh, "drums", { solo: true }))).toBeCloseTo(0.85 ** 2);
    expect(rescue({ ...fresh, master: 0 })).toBeCloseTo(0.85 ** 2);
    // Si se oía, va como estaba.
    expect(rescue(change(fresh, "pad", { level: 0.3 }))).toBeCloseTo(0.3 ** 2);
  });
});

describe("la grabación original", () => {
  const whole = { id: "mezcla", name: "Full Mix", kind: "reference" };
  const both = freshMix({ ...song, stems: [...song.stems, whole] });
  const output = (mix: Mix) => levels(mix, count + 1).stems[count];
  const listening = change(both, "stem:mezcla", { solo: true });

  it("no se suma a la banda: sonaría todo dos veces", () => {
    expect(both.groups.at(-1)).toMatchObject({ name: "Original", original: true });
    expect(output(both)?.gain).toBe(0);
    // Con otra sola, tampoco. Y no es algo callado que convenga avisar.
    expect(output(change(both, "bass", { solo: true }))?.gain).toBe(0);
    expect(isHushed(change(both, "reference", { level: 0 }))).toBe(false);
  });

  it("se la oye sola, con el click", () => {
    for (const mix of [listening, change(both, "reference", { solo: true })]) {
      const { stems, click, pad } = levels(mix, count + 1);
      expect(stems.flatMap(({ gain }, stem) => (gain > 0 ? [stem] : []))).toEqual([count]);
      expect([click.gain > 0, pad.gain]).toEqual([true, 0]);
      expect(isHushed(mix)).toBe(true);
    }
  });

  it("sale por donde sale el click: la iglesia no la oye", () => {
    expect(output(listening)?.route).toEqual(STEREO);
    const apart = setClickApart(listening, true);
    expect(output(apart)?.route).toEqual(LEFT);
    expect(isClickApart(apart)).toBe(true);
    // Repartido a mano es lo mismo, aunque ella no tenga un lado que elegir.
    const byHand = song.stems
      .filter(({ kind }) => kind !== "click")
      .map(({ id }) => `stem:${id}`)
      .concat("pad")
      .reduce((mix, id) => change(mix, id, { route: RIGHT }), listening);
    const split = change(byHand, "click", { route: LEFT });
    expect([isClickApart(split), guidesApart(split)]).toEqual([true, true]);
    expect(output(split)?.route).toEqual(LEFT);
  });

  it("si es lo único que trajeron, es lo que se toca", () => {
    const guide = { id: "voz", name: "Voz", kind: "guide" };
    const mix = freshMix({ ...song, stems: [guide, whole] });
    expect(mix.groups.some(({ original }) => original)).toBe(false);
    expect(levels(mix, 2).stems.map(({ gain }) => gain)).toEqual([1, 1]);
    expect(levels(setClickApart(mix, true), 2).stems.map(({ route }) => route)).toEqual([
      LEFT,
      RIGHT,
    ]);
  });
});

describe("los volúmenes de fábrica", () => {
  it("vuelven sin tocar los lados, que dependen de cómo está conectado el equipo", () => {
    const apart = setClickApart(fresh, true);
    const moved = change(change(apart, "drums", { level: 0.3 }), "stem:bass", { muted: true });
    expect(resetLevels({ ...moved, master: 0.4 }, song)).toEqual(apart);
    expect(resetLevels(change(fresh, "pad", { solo: true }), song)).toEqual(fresh);
  });
});

describe("los lados", () => {
  it("el click de un lado y la banda del otro, de una vez", () => {
    expect(isClickApart(fresh)).toBe(false);
    const apart = setClickApart(fresh, true);
    expect(isClickApart(apart)).toBe(true);
    expect([find(apart, "click").route, find(apart, "drums").route]).toEqual([LEFT, RIGHT]);
    expect(setClickApart(apart, false)).toEqual(fresh);
  });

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
      removeItem: (key: string) => store.delete(key),
    });
  });

  it("vuelve igual, menos lo que estaba solo", () => {
    const quiet = change(fresh, "drums", { level: 0.4, muted: true, route: LEFT });
    saveMix(song, { ...change(quiet, "bass", { solo: true }), master: 0.9 });
    expect(savedMix(song)).toEqual({ ...quiet, master: 0.9 });
  });

  it("el volumen de cada instrumento es de su canción, y lo demás vale para todas", () => {
    const other = { ...song, id: "Otra" };
    const mine = setClickApart(
      change(change(fresh, "drums", { level: 0.4 }), "click", { level: 0.6 }),
      true,
    );
    saveMix(song, change({ ...mine, master: 0.7 }, "stem:bass", { level: 0.2 }));

    const theirs = savedMix(other);
    const level = (id: string) =>
      [...theirs.groups, ...theirs.tracks].find((one) => one.id === id)?.level;
    expect([theirs.master, level("click"), level("drums"), level("stem:bass")]).toEqual([
      0.7, 0.6, 1, 1,
    ]);
    // Los lados dependen de los cables, no de la canción.
    expect(isClickApart(theirs)).toBe(true);

    saveMix(other, change(theirs, "drums", { level: 0.9 }));
    expect(savedMix(song).groups.find(({ id }) => id === "drums")?.level).toBe(0.4);
    forgetMix(song.id);
    expect(savedMix(song).groups.find(({ id }) => id === "drums")?.level).toBe(1);
  });

  it("una pista que sale por otro lado que su familia es cosa de esa canción", () => {
    const right = change(fresh, "drums", { route: RIGHT });
    saveMix(song, right);
    const split = change(right, "stem:kick", { route: LEFT });
    saveMix(song, split);
    expect(savedMix(song)).toEqual(split);
    const { groups, tracks } = savedMix({ ...song, id: "Otra" });
    expect([groups, tracks]).toEqual([right.groups, right.tracks]);
  });

  it("una familia que no había aparecido sale por donde salen las demás", () => {
    const more = {
      ...song,
      id: "Otra",
      stems: [
        ...song.stems,
        { id: "sax", name: "Saxo", kind: "winds" },
        { id: "voz", name: "Voz", kind: "guide" },
        { id: "mezcla", name: "Full Mix", kind: "reference" },
      ],
    };
    const route = (id: string) => find(savedMix(more), id).route;
    expect(route("winds")).toEqual(STEREO);
    saveMix(song, setClickApart(fresh, true));
    expect([route("winds"), route("stem:sax"), route("guide")]).toEqual([RIGHT, RIGHT, LEFT]);
    expect(isClickApart(savedMix(more))).toBe(true);
    // Con la banda repartida no se sabe: por los dos, así no falta en ninguno.
    saveMix(song, change(setClickApart(fresh, true), "bass", { route: LEFT }));
    expect(route("winds")).toEqual(STEREO);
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
    saveMix(song, fresh);
    expect(savedMix(song)).toEqual(fresh);
  });
});
