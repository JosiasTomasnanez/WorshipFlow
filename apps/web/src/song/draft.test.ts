import { describe, expect, it } from "vitest";
import { arrange, type Item, LONGEST, LONGEST_NAME, type Part, recorded } from "./arrangement";
import { demoSong } from "./demo";
import {
  add,
  again,
  alike,
  cut,
  type Draft,
  drop,
  earlier,
  hinted,
  join,
  move,
  partAt,
  rename,
  shorten,
  stage,
  stageAlike,
} from "./draft";

const song = demoSong("full");
const start: Draft = { ...recorded(song), chosen: 0, bar: 0 };
const [INTRO, VERSE, CHORUS] = [0, 1, 2];
const names = (draft: Draft) => draft.parts.map((part) => part.name);
/** Lo que se va a oír, compás por compás de la grabación. */
const heard = ({ parts, order }: Draft) =>
  order.flatMap((part): Item[] => {
    if (typeof part !== "number") return [part];
    const { bar } = parts[part] as Part;
    return Array.from({ length: (parts[part + 1]?.bar ?? 50) - bar }, (_, n) => bar + n);
  });

describe("armar el orden", () => {
  const draft = (order: Item[], chosen: number): Draft => ({ ...start, order, chosen });

  it("tocando partes se van sumando en ese orden", () => {
    const built = [INTRO, VERSE, CHORUS, CHORUS].reduce(add, draft([], -1));
    expect(built).toEqual(draft([INTRO, VERSE, CHORUS, CHORUS], 3));
  });

  it("una parte entra atrás de la elegida", () => {
    expect(add(draft([0, 1, 2], 0), 7)).toEqual(draft([0, 7, 1, 2], 1));
    expect(again(draft([0, 1, 2], 1))).toEqual(draft([0, 1, 1, 2], 2));
  });

  it("se pueden sacar varias seguidas, hasta no dejar ninguna", () => {
    const less = drop(drop(draft([0, 1, 2, 3], 1)));
    expect(less).toEqual(draft([0, 3], 1));
    expect(drop(less)).toEqual(draft([0], 0));
    expect(drop(draft([0], 0))).toEqual(draft([], -1));
  });

  it("se corre de a un lugar", () => {
    expect(move(draft([5, 6, 7], 1), 1)).toEqual(draft([5, 7, 6], 2));
    expect(move(draft([5, 6, 7], 1), -1)).toEqual(draft([6, 5, 7], 0));
  });

  it("las que no tienen final se suman y se corren igual, y no se repiten", () => {
    const talk = add(draft([INTRO, VERSE], 0), "both");
    expect([talk.order, talk.chosen]).toEqual([[INTRO, "both", VERSE], 1]);
    expect(move(talk, 1).order).toEqual([INTRO, VERSE, "both"]);
    expect(drop(talk).order).toEqual([INTRO, VERSE]);
    expect(again(talk)).toBe(talk);
  });

  it("lo que no se puede hacer devuelve lo mismo", () => {
    const empty = draft([], -1);
    const full = draft(Array(LONGEST).fill(CHORUS), 3);
    const [first, last] = [draft([5, 6, 7], 0), draft([5, 6, 7], 2)];
    expect(again(empty)).toBe(empty);
    expect(drop(empty)).toBe(empty);
    expect(move(empty, 1)).toBe(empty);
    expect(move(first, -1)).toBe(first);
    expect(move(last, 1)).toBe(last);
    expect(add(full, VERSE)).toBe(full);
    expect(again(full)).toBe(full);
  });
});

describe("lo que cambia en cada parte", () => {
  const draft = (order: Item[], chosen: number): Draft => ({ ...start, order, chosen });
  const quiet = { tracks: { bass: 0 } };
  const calm = (part: number) => ({ part, scene: quiet });

  it("es de ese lugar del orden: el otro coro sigue como estaba", () => {
    const once = stage(draft([CHORUS, VERSE, CHORUS], 2), quiet);
    expect(once.order).toEqual([CHORUS, VERSE, calm(CHORUS)]);
    // Con todo como en la mezcla vuelve a ser una parte común.
    expect(stage(once, { tracks: { bass: 1 } }).order).toEqual([CHORUS, VERSE, CHORUS]);
    expect(stage(once, {}).order).toEqual([CHORUS, VERSE, CHORUS]);
  });

  it("se repite, se corre y se saca con la parte", () => {
    const once = draft([calm(CHORUS), VERSE], 0);
    expect(again(once).order).toEqual([calm(CHORUS), calm(CHORUS), VERSE]);
    expect(move(once, 1).order).toEqual([VERSE, calm(CHORUS)]);
    expect(drop(once).order).toEqual([VERSE]);
  });

  it("de un toque queda igual en todos los coros, y no en lo demás", () => {
    const [verse, chorus] = [VERSE, CHORUS].map((part) => start.parts[part] as Part);
    expect([verse?.kind, chorus?.kind]).toEqual(["verse", "chorus"]);
    const one = draft([calm(CHORUS), VERSE, "pad", CHORUS, CHORUS], 0);
    expect(alike(one)).toEqual([3, 4]);
    expect(stageAlike(one).order).toEqual([calm(CHORUS), VERSE, "pad", calm(CHORUS), calm(CHORUS)]);
    // También para sacarlo de todos.
    const back = stageAlike(stage(stageAlike(one), {}));
    expect(back.order).toEqual([CHORUS, VERSE, "pad", CHORUS, CHORUS]);
  });

  it("de una que la app no reconoce, solo las que se llaman igual", () => {
    const parts = start.parts.map((part, at) => ({
      ...part,
      kind: "interlude" as const,
      name: at < 2 ? "Solo" : `Otra ${at}`,
    }));
    expect(alike({ ...draft([0, 1, 2, 0], 0), parts })).toEqual([1, 3]);
  });

  it("en una sin final no hay banda que cambiar", () => {
    const pad = draft([VERSE, "pad", "pad"], 1);
    expect(stage(pad, quiet).order).toEqual(pad.order);
    expect(alike(pad)).toEqual([]);
  });

  it("al cortar va en las dos mitades, y al unir queda en la que sigue", () => {
    const before: Draft = { ...start, order: [calm(CHORUS), 7], chosen: 0, bar: 16 };
    const halves = cut(before);
    expect(halves.order).toEqual([calm(CHORUS), calm(CHORUS + 1), 8]);
    expect(join(halves).order).toEqual(before.order);
  });

  it("si llega después o de a poco, al cortar la segunda mitad ya está cambiada", () => {
    const scene = { ...quiet, from: 1, over: 2 };
    const before: Draft = { ...start, order: [{ part: CHORUS, scene }, 7], chosen: 0, bar: 16 };
    expect(cut(before).order).toEqual([{ part: CHORUS, scene }, calm(CHORUS + 1), 8]);
  });
});

describe("terminar antes", () => {
  const draft = (order: Item[], chosen: number): Draft => ({ ...start, order, chosen });

  it("es de ese lugar del orden, y vuelve a ser una parte común", () => {
    const once = shorten(draft([CHORUS, VERSE, CHORUS], 2), 3);
    expect(once.order).toEqual([CHORUS, VERSE, { part: CHORUS, less: 3 }]);
    expect(shorten(once, 0).order).toEqual([CHORUS, VERSE, CHORUS]);
  });

  it("no se pierde al cambiar cómo suena, ni se copia con eso a los demás", () => {
    const quiet = { tracks: { bass: 0 } };
    const once = stage(shorten(draft([CHORUS, CHORUS], 0), 3), quiet);
    expect(once.order[0]).toEqual({ part: CHORUS, scene: quiet, less: 3 });
    expect(stageAlike(once).order[1]).toEqual({ part: CHORUS, scene: quiet });
    expect(stage(once, {}).order[0]).toEqual({ part: CHORUS, less: 3 });
  });

  it("al cortarla, la que termina antes es la segunda mitad. Y al unir, la entera", () => {
    const before: Draft = { ...start, order: [{ part: CHORUS, less: 3 }, 7], chosen: 0, bar: 16 };
    const halves = cut(before);
    expect(halves.order).toEqual([CHORUS, { part: CHORUS + 1, less: 3 }, 8]);
    expect(join(halves).order).toEqual(before.order);
  });
});

describe("la indicación para los que tocan", () => {
  const draft = (order: Item[], chosen: number): Draft => ({ ...start, order, chosen });
  const quiet = { tracks: { bass: 0 } };

  it("es de ese lugar del orden, y sin ella vuelve a ser una parte común", () => {
    const once = hinted(draft([CHORUS, VERSE, CHORUS], 2), "  Entra   la batería ");
    expect(once.order).toEqual([CHORUS, VERSE, { part: CHORUS, hint: "Entra la batería" }]);
    expect(hinted(once, "").order).toEqual([CHORUS, VERSE, CHORUS]);
    expect(hinted(draft(["pad"], 0), "Suave").order).toEqual(["pad"]);
  });

  it("no se pierde al cambiar otra cosa, ni se copia a los demás", () => {
    const once = shorten(stage(hinted(draft([CHORUS, CHORUS], 0), "Suave"), quiet), 2);
    expect(once.order[0]).toEqual({ part: CHORUS, scene: quiet, less: 2, hint: "Suave" });
    expect(stageAlike(once).order[1]).toEqual({ part: CHORUS, scene: quiet });
  });

  it("al cortar va en la primera mitad, y al unir queda", () => {
    const soft = { part: CHORUS, hint: "Suave" };
    const before: Draft = { ...start, order: [soft, 7], chosen: 0, bar: 16 };
    const halves = cut(before);
    expect(halves.order).toEqual([soft, CHORUS + 1, 8]);
    expect(join(halves).order).toEqual(before.order);
    const second = hinted({ ...halves, order: [CHORUS, CHORUS + 1, 8], chosen: 1 }, "Suave");
    expect(join(second).order).toEqual(before.order);
  });

  it("llega a la parte armada, y no a las otras que se llaman igual", () => {
    const order = [{ part: CHORUS, hint: "Suave" }, CHORUS];
    const { sections } = arrange(demoSong("full"), { parts: start.parts, order });
    expect(sections.map(({ hint }) => hint)).toEqual(["Suave", undefined]);
  });
});

describe("cortar a mano", () => {
  it("cortar no cambia lo que se oye, aunque la parte vaya varias veces", () => {
    const before: Draft = { ...start, order: [0, 2, 2, 1, 2, 7], chosen: 4, bar: 16 };
    const after = cut(before);
    expect(names(after).slice(1, 5)).toEqual(["Verso 1", "Coro", "Coro B", "Interludio"]);
    expect(after.parts[3]).toEqual({ bar: 16, name: "Coro B", kind: "chorus", early: 0 });
    expect(after.order).toEqual([0, 2, 3, 2, 3, 1, 2, 3, 8]);
    expect(heard(after)).toEqual(heard(before));
    // Sigue elegida la misma.
    expect(after.chosen).toBe(6);
  });

  it("cortar y unir no toca las que no están grabadas", () => {
    const before: Draft = { ...start, order: ["pad", VERSE, "click", CHORUS], chosen: 2, bar: 8 };
    const after = cut(before);
    expect(after.order).toEqual(["pad", VERSE, VERSE + 1, "click", CHORUS + 1]);
    expect(after.order[after.chosen]).toBe("click");
    expect(join(after)).toEqual(before);
  });

  it("quitar el corte lo deja como estaba", () => {
    const before: Draft = { ...start, order: [0, 2, 2, 1, 2, 7], chosen: 4, bar: 16 };
    expect(join(cut(before))).toEqual(before);
  });

  it("al unir, la mitad que iba sola pasa a ser la parte entera", () => {
    const halves = cut({ ...start, bar: 16 });
    const only = join({ ...halves, order: [3, 0, 2], chosen: 1 });
    expect(only.order).toEqual([2, 0, 2]);
    expect(only.chosen).toBe(1);
  });

  it("al unir no quedan dos elegidas ni ninguna", () => {
    const halves = cut({ ...start, bar: 16 });
    for (const [chosen, stays] of [0, 1, 2, 3, 4].map((at) => [at, [0, 1, 1, 2, 3][at]] as const)) {
      const { order, chosen: now } = join({ ...halves, order: [0, 2, 3, 4, 2], chosen });
      expect(order).toEqual([0, 2, 3, 2]);
      expect(now).toBe(stays);
    }
    expect(join({ ...halves, order: [], chosen: -1 }).chosen).toBe(-1);
  });

  it("no se corta donde ya empieza una parte, ni se une la primera", () => {
    for (const bar of [0, 4, 12]) {
      const draft = { ...start, bar };
      expect(cut(draft)).toBe(draft);
    }
    const first = { ...start, bar: 0 };
    const middle = { ...start, bar: 15 };
    expect(join(first)).toBe(first);
    expect(join(middle)).toBe(middle);
  });

  it("tiene el mismo tope que el orden", () => {
    const full: Draft = { ...start, order: Array(LONGEST).fill(CHORUS), bar: 16 };
    expect(cut(full)).toBe(full);
    const free: Draft = { ...start, order: Array(LONGEST).fill(CHORUS), bar: 5 };
    expect(cut(free).order).toHaveLength(LONGEST);
  });

  it("cada pedazo tiene su nombre", () => {
    let draft = start;
    for (const bar of [16, 14, 18]) draft = cut({ ...draft, bar });
    expect(names(draft).slice(2, 6)).toEqual(["Coro", "Coro C", "Coro B", "Coro D"]);
  });

  it("en un nombre largo se acorta el nombre, y no la letra que los distingue", () => {
    const long = "Puente instrumental dos";
    const named = rename({ ...start, bar: 16 }, long);
    const halves = names(cut(named)).slice(2, 4);
    expect(halves).toEqual([long, "Puente instrumental do B"]);
    for (const name of halves) expect(name.length).toBeLessThanOrEqual(LONGEST_NAME);
    // Si el corte cae en un espacio, no queda uno de más.
    const spaced = names(cut(rename({ ...start, bar: 16 }, "Coro final con la banda x")));
    expect(spaced[3]).toBe("Coro final con la band B");
  });

  it("se corta en cualquier compás y la canción se arma igual", () => {
    let tiny: Draft = { ...start, order: [0] };
    for (let bar = 1; bar < 40; bar++) tiny = cut({ ...tiny, bar });
    const { sections, timeline } = arrange(song, { ...tiny, order: [5, 5, 3, 0, 39] });
    expect(sections.map((section) => section.bars).slice(0, 4)).toEqual([1, 1, 1, 1]);
    expect(timeline.cuts).toHaveLength(5);
  });
});

describe("nombre y entrada", () => {
  it("cambia el nombre y el color de la parte donde está el compás elegido", () => {
    const named = rename({ ...start, bar: 6 }, "  Puente   nuevo ");
    expect(named.parts[VERSE]).toEqual({ bar: 4, name: "Puente nuevo", kind: "bridge", early: 0 });
    expect(names(named).filter((name) => name !== "Puente nuevo")).toHaveLength(7);
  });

  it("se le elige otro color, y todas las que se llaman igual van de ese", () => {
    const pink = rename({ ...start, bar: 12 }, "Coro", "pink");
    const chorus = pink.parts.filter(({ name }) => name === "Coro");
    expect(chorus.length).toBeGreaterThan(1);
    // Se ve de otro color, y para lo demás sigue siendo un coro.
    for (const { kind, color } of chorus) expect([kind, color]).toEqual(["chorus", "pink"]);
    expect(pink.parts.filter(({ color }) => color)).toEqual(chorus);
    expect(rename(pink, "Coro", "pink")).toBe(pink);
    // La mitad que se corta sigue del mismo.
    expect(cut({ ...pink, bar: 16 }).parts[CHORUS + 1]).toMatchObject({
      name: "Coro B",
      color: "pink",
    });
    // Y se vuelve al de siempre.
    expect(rename(pink, "Coro").parts).toEqual(start.parts);
  });

  it("con otro color se toca igual", () => {
    const { parts, order } = rename({ ...start, bar: 12 }, "Coro", "pink");
    const [before, after] = [arrange(song, start), arrange(song, { parts, order })];
    expect(after.timeline).toEqual(before.timeline);
    expect(after.sections[CHORUS]).toEqual({ ...before.sections[CHORUS], color: "pink" });
    // Lo que se arma de ahí en más ya sabe de qué color es.
    expect(recorded(after).parts).toEqual(parts);
  });

  it("sin nombre queda el que tenía", () => {
    const draft = { ...start, bar: 6 };
    for (const name of ["", "   ", "Verso 1"]) expect(rename(draft, name)).toBe(draft);
    expect(rename(draft, "a".repeat(80)).parts[VERSE]?.name).toHaveLength(24);
  });

  it("se adelanta de a un golpe, hasta un compás, y vuelve a cero", () => {
    let draft: Draft = { ...start, bar: 14 };
    const seen = Array.from({ length: 5 }, () => {
      draft = earlier(draft, song.beatsPerBar);
      return draft.parts[CHORUS]?.early;
    });
    expect(seen).toEqual([1, 2, 3, 4, 0]);
    const first = { ...start, bar: 2 };
    expect(earlier(first, song.beatsPerBar)).toBe(first);
  });

  it("sabe en qué parte cae cada compás", () => {
    expect([0, 3, 4, 11, 12, 49, 99].map((bar) => partAt(start.parts, bar))).toEqual([
      0, 0, 1, 1, 2, 7, 7,
    ]);
  });
});
