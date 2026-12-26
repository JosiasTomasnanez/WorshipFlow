import { describe, expect, test } from "vitest";
import {
  ago,
  asText,
  between,
  copied,
  dayOf,
  headline,
  inOrder,
  isPast,
  lastingName,
  lastTimes,
  moved,
  newSetlist,
  planned,
  poster,
  type Setlist,
  usedElsewhere,
  using,
} from "./setlist";

const at = (day: string, hour = 12) => {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  return new Date(year, month - 1, date, hour);
};
/** Un jueves. */
const NOW = at("2026-12-24");

const setlist = (date: string, more: Partial<Setlist> = {}): Setlist => ({
  id: date || "sin fecha",
  added: 0,
  name: "",
  date,
  entries: [],
  ...more,
});

describe("la fecha", () => {
  test("uno nuevo es para el domingo que viene, y el domingo es para ese mismo día", () => {
    expect(newSetlist(NOW).date).toBe("2026-12-27");
    expect(newSetlist(at("2026-12-27", 0)).date).toBe("2026-12-27");
    expect(newSetlist(at("2026-12-27", 23)).date).toBe("2026-12-27");
    // El que sigue ya es del otro año.
    expect(newSetlist(at("2026-12-28")).date).toBe("2027-01-03");
  });

  test("el día es el de este equipo, a cualquier hora", () => {
    expect(dayOf(at("2026-01-05", 0))).toBe("2026-01-05");
    expect(dayOf(at("2026-01-05", 23))).toBe("2026-01-05");
  });

  test("se la escribe como se la dice", () => {
    const title = (date: string, name = "") => headline({ date, name }, NOW).title;
    expect(title("2026-12-27")).toBe("Domingo 27 de diciembre");
    expect(title("2026-12-24")).toBe("Hoy, jueves 24 de diciembre");
    expect(title("2026-12-25")).toBe("Mañana, viernes 25 de diciembre");
    // El año se dice cuando hace falta para saber cuál es.
    expect(title("2027-01-03")).toBe("Domingo 3 de enero");
    expect(title("2025-12-21")).toBe("Domingo 21 de diciembre de 2025");
  });

  test("sin fecha va por su nombre", () => {
    expect(headline({ date: "", name: "Campamento" }, NOW)).toEqual({
      title: "Campamento",
      detail: "",
    });
    expect(headline({ date: "", name: "" }, NOW).title).toBe("Sin fecha");
    expect(headline({ date: "2026-12-27", name: "A la noche" }, NOW).detail).toBe("A la noche");
  });

  test("en grande van el día y el número, y arriba lo que falta para no confundirse", () => {
    const shown = (date: string, name = "") => poster({ date, name }, NOW);
    expect(shown("2026-12-24")).toEqual({ over: "Hoy", title: "Jueves 24" });
    expect(shown("2026-12-25", "Navidad")).toEqual({
      over: "Mañana · Navidad",
      title: "Viernes 25",
    });
    expect(shown("2027-01-03")).toEqual({ over: "Enero", title: "Domingo 3" });
    expect(shown("2025-12-21")).toEqual({ over: "Diciembre de 2025", title: "Domingo 21" });
    expect(shown("", "Campamento")).toEqual({ over: "", title: "Campamento" });
    expect(shown("")).toEqual({ over: "", title: "Sin fecha" });
  });

  test("primero el que viene y al final los que ya pasaron", () => {
    const all = [
      setlist("2026-11-01"),
      setlist("2027-01-03"),
      setlist("", { id: "viejo", added: 1 }),
      setlist("2026-12-24", { id: "a la tarde", added: 5 }),
      setlist("2026-12-20"),
      setlist("", { id: "nuevo", added: 2 }),
      setlist("2026-12-24", { id: "a la mañana", added: 4 }),
      setlist("2026-12-27"),
    ];
    expect(inOrder(all, NOW).map(({ id }) => id)).toEqual([
      "a la tarde",
      "a la mañana",
      "2026-12-27",
      "2027-01-03",
      "nuevo",
      "viejo",
      "2026-12-20",
      "2026-11-01",
    ]);
    expect(isPast(setlist("2026-12-24"), NOW)).toBe(false);
    expect(isPast(setlist(""), NOW)).toBe(false);
    expect(isPast(setlist("2026-12-23"), NOW)).toBe(true);
  });
});

describe("la última vez que fue una canción", () => {
  const [firme, santo] = [planned("x", "Firme"), planned("y", "Santo")];

  test("cuentan los repertorios que ya pasaron y el de hoy, no los que vienen ni los que no tienen día", () => {
    const all = [
      setlist("2026-12-27", { entries: [firme, santo] }),
      setlist("2026-12-20", { entries: [firme] }),
      setlist("2026-12-24", { entries: [planned("z", "Otra")] }),
      setlist("2026-11-01", { entries: [firme, santo] }),
      setlist("", { entries: [planned("w", "Sin día")] }),
    ];
    expect([...lastTimes(all, NOW)].sort()).toEqual([
      ["x", "2026-12-20"],
      ["y", "2026-11-01"],
      ["z", "2026-12-24"],
    ]);
  });

  test("se dice como lo diría cualquiera", () => {
    const said = {
      "2026-12-24": "hoy",
      "2026-12-23": "ayer",
      "2026-12-13": "hace 11 días",
      "2026-12-06": "hace 3 semanas",
      "2026-11-01": "hace 8 semanas",
      "2026-08-02": "hace 5 meses",
      "2025-12-28": "hace 1 año",
      "2024-12-22": "hace 2 años",
    };
    for (const [day, text] of Object.entries(said)) expect(ago(day, NOW), day).toBe(text);
  });
});

test("un orden que se armó para un repertorio se reconoce por su día, valga cuando valga", () => {
  expect(lastingName(setlist("2026-12-27", { name: "Santa Cena" }))).toBe(
    "Domingo 27 de diciembre",
  );
  expect(lastingName(setlist("", { name: "Retiro" }))).toBe("Retiro");
  expect(lastingName(setlist(""))).toBe("Un repertorio");
});

describe("las canciones", () => {
  test("mover una corre a las demás", () => {
    const list = ["a", "b", "c", "d"];
    expect(moved(list, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moved(list, 3, 0)).toEqual(["d", "a", "b", "c"]);
    expect(moved(list, 1, 1)).toBe(list);
    expect(moved(list, 1, 4)).toBe(list);
    expect(list).toEqual(["a", "b", "c", "d"]);
  });

  test("la misma puede ir dos veces", () => {
    const [one, other] = [planned("x", "Firme"), planned("x", "Firme")];
    expect(one.id).not.toBe(other.id);
  });

  test("se sabe en cuáles está cada una", () => {
    const pad = between("Oración", {
      what: "pad",
      key: "G",
      tempo: 75,
      beatsPerBar: 4,
      beatUnit: 4,
    });
    const all = [
      setlist("2026-12-27", { entries: [planned("x", "Firme"), pad] }),
      setlist("2027-01-03", { entries: [pad] }),
    ];
    expect(using(all, "x").map(({ date }) => date)).toEqual(["2026-12-27"]);
    expect(using(all, "y")).toEqual([]);
  });

  test("se sabe qué órdenes se usan además de en un renglón", () => {
    const as = (order?: string) => ({ ...planned("x", "Firme"), order });
    const [first, again, plain] = [as("corto"), as("solo ese día"), as()];
    const all = [
      setlist("2026-12-27", { entries: [first, again, plain] }),
      setlist("2027-01-03", { entries: [{ ...first, order: "largo" }] }),
    ];
    const used = (entry: { id: string }) => [...usedElsewhere(all, "2026-12-27", entry.id)];
    expect(used(first)).toEqual(["solo ese día", "largo"]);
    expect(used(again)).toEqual(["corto", "largo"]);
    expect(used(plain)).toEqual(["corto", "solo ese día", "largo"]);
  });
});

describe("volver a usarlo", () => {
  const entries = [planned("x", "Firme"), planned("y", "Santo")];

  test("es otro, con lo mismo", () => {
    const before = setlist("2026-12-27", { name: "A la noche", entries });
    const copy = copied(before, NOW);
    expect(copy.id).not.toBe(before.id);
    expect(copy.name).toBe("A la noche");
    expect(copy.entries.map(({ title }) => title)).toEqual(["Firme", "Santo"]);
    // Cambiar uno no puede tocar al otro.
    const ids = new Set([...before.entries, ...copy.entries].map(({ id }) => id));
    expect(ids.size).toBe(4);
  });

  test("va para el domingo siguiente, y nunca para uno que ya pasó", () => {
    expect(copied(setlist("2026-12-27"), NOW).date).toBe("2027-01-03");
    expect(copied(setlist("2026-12-25"), NOW).date).toBe("2026-12-27");
    expect(copied(setlist("2026-10-04"), NOW).date).toBe("2026-12-27");
    expect(copied(setlist(""), NOW).date).toBe("");
  });
});

test("para la banda va escrito, con las notas", () => {
  const entries = [
    { ...planned("x", "Firme"), note: "Empieza la voz sola" },
    between("Oración", { what: "pad", key: "G", tempo: 75, beatsPerBar: 4, beatUnit: 4 }),
  ];
  const text = asText(setlist("2026-12-24", { name: "A la noche", entries }), NOW, (entry) => ({
    title: entry.title,
    detail: "moment" in entry ? "" : "D, 120",
  }));
  // Quien lo lee mañana no puede creer que es hoy.
  expect(text).toBe(
    [
      "Jueves 24 de diciembre",
      "A la noche",
      "",
      "1. Firme (D, 120)",
      "   Empieza la voz sola",
      "2. Oración",
    ].join("\n"),
  );
});
