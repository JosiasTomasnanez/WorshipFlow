import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Route } from "../audio/protocol";
import { demoSong } from "../song/demo";
import {
  change,
  freshMix,
  guidesApart,
  levels,
  type Mix,
  mixedUp,
  resetLevels,
  routeOf,
  savedMix,
  savedRoutes,
  saveMix,
  saveRoutes,
  sides,
  toggleSide,
} from "./mix";
import { choices, isRoute, pair, routeName, single, spread } from "./spread";
import { saveCode, savedCode } from "./timecode";

const memory = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => memory.set(key, value),
  removeItem: (key: string) => memory.delete(key),
});
beforeEach(() => memory.clear());

const FAMILIES = [
  ...["drums", "bass", "guitar", "keys", "synth", "strings", "winds", "voices", "other", "pad"],
];
const song = demoSong("full");
const open = (outputs: number, which = song): Mix => savedMix(which, undefined, outputs);
const routes = (mix: Mix) => Object.fromEntries(mix.groups.map(({ id, route }) => [id, route]));
const named = (outputs: number) => {
  const by = spread(outputs);
  return Object.fromEntries(["click", "guide", ...FAMILIES].map((id) => [id, routeName(by(id))]));
};

describe("cada cosa por su canal de la consola", () => {
  it("con cuatro canales la banda va junta, y nunca con el click", () => {
    const { click, guide, ...band } = named(4);
    expect([click, guide]).toEqual(["1", "2"]);
    expect(new Set(Object.values(band))).toEqual(new Set(["3 y 4"]));
  });

  it("con más canales se separan primero la batería con el bajo, y después las voces", () => {
    expect(named(6)).toMatchObject({
      drums: "3 y 4",
      bass: "3 y 4",
      keys: "5 y 6",
      voices: "5 y 6",
    });
    expect(named(8)).toMatchObject({
      drums: "3 y 4",
      keys: "5 y 6",
      pad: "5 y 6",
      voices: "7 y 8",
    });
    expect(named(10)).toMatchObject({ drums: "3 y 4", bass: "5 y 6", voices: "9 y 10" });
  });

  it("con cualquier cantidad entra todo, y sin canales salteados", () => {
    for (let outputs = 4; outputs <= 32; outputs += 2) {
      const by = spread(outputs);
      const used = new Set<number>();
      for (const id of [...FAMILIES, "reference"]) {
        expect(isRoute(by(id), outputs), `${id} con ${outputs}`).toBe(true);
        expect(by(id).left).toBeGreaterThan(1);
        used.add(by(id).left);
      }
      const count = Math.min(outputs / 2 - 1, FAMILIES.length);
      expect([...used].sort((a, b) => a - b)).toEqual(
        Array.from({ length: count }, (_, index) => 2 + 2 * index),
      );
    }
  });

  it("el del código de tiempo no lo usa nadie más, y lo demás se reparte en los que quedan", () => {
    for (let outputs = 4; outputs <= 32; outputs += 2) {
      for (let taken = 2; taken < outputs; taken++) {
        const by = spread(outputs, taken);
        for (const id of [...FAMILIES, "reference", "click", "guide"]) {
          expect(isRoute(by(id), outputs, taken), `${id}: ${taken} de ${outputs}`).toBe(true);
        }
      }
    }
    // Con cuatro queda uno solo para la banda, y nunca es el del click.
    expect(routeName(spread(4, 3)("drums"))).toBe("3");
    expect(routeName(spread(4, 2)("drums"))).toBe("4");
    expect(routeName(spread(8, 7)("voices"))).toBe("5 y 6");
    expect(choices(4, 3).map(routeName)).toEqual(["1 y 2", "1", "2", "3"]);
    expect(isRoute(pair(2), 4, 3)).toBe(false);
  });

  it("se puede elegir cada par, o uno solo", () => {
    expect(choices(4).map(routeName)).toEqual(["1 y 2", "1", "2", "3 y 4", "3", "4"]);
    expect(choices(32).every((one) => isRoute(one, 32))).toBe(true);
    const wrong: Route[] = [
      ...[
        pair(1),
        pair(4),
        single(4),
        single(-1),
        { left: 3, right: 2 },
        { left: 0.5, right: 0.5 },
      ],
    ];
    for (const one of wrong) expect(isRoute(one, 4), JSON.stringify(one)).toBe(false);
  });
});

describe("la mezcla con muchos canales", () => {
  it("empieza repartida, y con dos canales sigue como siempre", () => {
    const mix = open(8);
    expect(routes(mix)).toMatchObject({ click: single(0), guide: single(1), drums: pair(2) });
    expect(guidesApart(mix)).toBe(true);
    // El volumen general es el de la banda: a los músicos el click les sigue llegando.
    expect(levels({ ...mix, master: 0 }, song.stems.length).master).toEqual({ band: 0, guides: 1 });
    expect(new Set(Object.values(routes(open(2))).map(routeName))).toEqual(new Set(["1 y 2"]));
  });

  it("los lados son los dos canales que le tocaron", () => {
    expect(sides({ route: pair(4) })).toEqual({ left: true, right: true });
    expect(sides({ route: single(5) })).toEqual({ left: false, right: true });
    expect(toggleSide(pair(4), "left")).toEqual(single(5));
    expect(toggleSide(pair(4), "right")).toEqual(single(4));
    expect(toggleSide(single(5), "left")).toEqual(pair(4));
    expect(toggleSide(single(5), "right")).toEqual(single(4));
  });

  it("avisa si algo quedó en el canal del click o de la guía", () => {
    const mix = open(8);
    expect(mixedUp(mix)).toEqual([]);
    const leaking = change(mix, "bass", { route: pair(0) });
    expect(mixedUp(leaking).map(({ name }) => name)).toEqual(["Bajo"]);
    expect(guidesApart(leaking)).toBe(false);
  });

  it("una familia puede ir repartida, y se nota", () => {
    const mix = open(8);
    const drums = mix.groups.find(({ id }) => id === "drums");
    const [first] = mix.tracks.filter(({ stems }) => drums?.stems.includes(stems[0] as number));
    if (!drums || !first) throw new Error("el himno trae batería");
    expect(routeOf(mix, drums)).toEqual(pair(2));
    const apart = change(mix, first.id, { route: single(7) });
    const group = apart.groups.find(({ id }) => id === "drums");
    if (!group) throw new Error("la familia sigue");
    expect(routeOf(apart, group)).toBeNull();
    saveMix(song, apart);
    expect(open(8)).toEqual(apart);
    // Es de esta canción: en las demás la batería va junta.
    expect(routes(open(8, { ...song, id: "Otra" })).drums).toEqual(pair(2));
  });

  it("cada consola recuerda lo suyo, y el cable de siempre también", () => {
    const cable = change(open(2), "click", { route: single(0) });
    saveMix(song, cable);
    const small = change(open(8), "bass", { route: single(6) });
    saveMix(song, small);
    const big = change(open(16), "bass", { route: single(15) });
    saveMix(song, big);
    expect([open(2), open(8), open(16)]).toEqual([cable, small, big]);
    expect(routes(open(8, { ...song, id: "Otra" })).bass).toEqual(single(6));
  });

  it("volver los volúmenes a cero no cambia por dónde sale", () => {
    const mix = change(open(8), "bass", { route: single(6), level: 0.2 });
    expect(resetLevels(mix, song)).toEqual({ ...change(open(8), "bass", { route: single(6) }) });
  });

  it("al prender el código de tiempo se corre lo que salía por ahí, y al apagarlo vuelve", () => {
    saveMix(song, change(open(8), "voices", { route: pair(6) }));
    const code = { ...savedCode(8), on: true };
    saveCode(code);
    const mix = open(8);
    expect(mix.taken).toBe(7);
    expect(routes(mix).voices).toEqual(pair(4));
    expect([...mix.groups, ...mix.tracks].some(({ route }) => route.right === 7)).toBe(false);
    expect(resetLevels(mix, song).taken).toBe(7);
    expect(savedRoutes(8)("voices")).toEqual(pair(4));
    // Con el cable de siempre no hay canal que darle.
    expect(open(2).taken).toBeNull();
    saveCode({ ...code, on: false });
    expect(routes(open(8)).voices).toEqual(pair(6));
  });

  it("lo que quedó guardado mal se reparte de nuevo", () => {
    for (const route8 of [[8, 9], [1, 2], ["2", "3"], [2], null, "2 3"]) {
      memory.set("mezcla", JSON.stringify({ channels: { bass: { route8 } } }));
      expect(routes(open(8)).bass, JSON.stringify(route8)).toEqual(pair(2));
    }
  });
});

describe("elegirlo sin abrir una canción", () => {
  it("vale para todas, y no toca los volúmenes ni el cable", () => {
    saveMix(song, change(change(open(2), "click", { level: 0.3 }), "click", { route: single(1) }));
    expect(savedRoutes(8)("bass")).toEqual(pair(2));
    saveRoutes(8, "bass", single(5));
    saveRoutes(8, "click", single(7));
    expect([savedRoutes(8)("bass"), savedRoutes(8)("click")]).toEqual([single(5), single(7)]);
    const mix = open(8);
    expect(routes(mix)).toMatchObject({ bass: single(5), click: single(7) });
    expect(mix.groups.find(({ id }) => id === "click")?.level).toBe(0.3);
    expect(routes(open(2)).click).toEqual(single(1));

    saveRoutes(8);
    expect(routes(open(8))).toEqual(routes(freshMix(song, undefined, 8)));
    expect(routes(open(2)).click).toEqual(single(1));
  });

  it("no hace aparecer la voz guía si tienen callado el click", () => {
    saveMix(song, change(open(2), "click", { muted: true }));
    const saved = JSON.parse(memory.get("mezcla") ?? "");
    delete saved.channels.guide;
    memory.set("mezcla", JSON.stringify(saved));
    saveRoutes(8, "guide", single(3));
    const guide = open(8).groups.find(({ id }) => id === "guide");
    expect(guide).toMatchObject({ muted: true, route: single(3) });
  });
});
