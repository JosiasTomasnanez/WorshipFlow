import { describe, expect, it } from "vitest";
import { demoSong, type Song } from "../song/demo";
import { momentSong } from "../song/moment";
import type { Moment } from "../song/setlist";
import { arrival, comingIn, facts, type Lineup, type Row } from "./lineup";

const song = demoSong("short");
const moment: Moment = { what: "both", key: "G", tempo: 72, beatsPerBar: 4, beatUnit: 4 };
const row = (id: string, song: Song | null, news: Partial<Row> = {}): Row => ({
  ...{ id, title: id, note: "", pass: "wait", song },
  ...news,
});
const lineup: Lineup = {
  ...{ id: "hoy", title: "Hoy", detail: "" },
  rows: [
    row("Firme", song),
    row("Oración", momentSong({ title: "Oración", moment }, 44_100), { moment }),
    row("La que borraron", null),
  ],
};
const ahead = (next: number | null, news = {}) => ({
  ...{ next, pass: "wait" as const, hurrying: false, trouble: null },
  ...news,
});

describe("lo que viene en el repertorio", () => {
  it("es la que sigue, con lo que hay que saber de ella", () => {
    expect(comingIn(lineup, ahead(1))).toMatchObject({ title: "Oración", failed: false });
    expect(comingIn(lineup, ahead(null))).toBeNull();
    // Una que no está no puede venir.
    expect(comingIn(lineup, ahead(2))).toBeNull();
  });

  it("dice cómo se va a pasar", () => {
    const said = (news: object) => {
      const coming = comingIn(lineup, ahead(1, news));
      return coming && arrival(coming);
    };
    expect(said({})).toBe("Después");
    expect(said({ pass: "go" })).toBe("Sigue sola");
    expect(said({ pass: "join" })).toBe("Sigue pegada");
    expect(said({ pass: "blend" })).toBe("Fundido");
    expect(said({ trouble: "no se pudo leer" })).toBe("No se pudo preparar");
    // Lo que se acaba de pedir es lo que importa.
    expect(said({ pass: "blend", hurrying: true })).toBe("Ya viene");
  });

  it("de una canción cuenta el tono, el tempo y lo que dura; de un momento, qué suena", () => {
    expect(lineup.rows.map((row) => facts(row, "letters"))).toEqual([
      "D · 84 · 1:02",
      "Click y pad en G, 72",
      "No está en este equipo",
    ]);
    expect(facts(row("", { ...song, key: "", tempo: 71.96 }), "letters")).toBe("72 · 1:02");
    expect(facts(row("", song), "latin")).toMatch(/^Re/);
  });
});
