import { describe, expect, it } from "vitest";
import { isAbout, MOST_THEMES, offered, themesIn, toggled, USUAL_THEMES } from "./themes";

describe("los temas de las canciones", () => {
  const songs = [{ themes: ["Navidad", "Épicas"] }, {}, { themes: ["navidad", "Adoración"] }];

  it("junta los que hay, sin repetirlos por una mayúscula", () => {
    expect(themesIn(songs)).toEqual(["Adoración", "Épicas", "Navidad"]);
    expect(themesIn([])).toEqual([]);
  });

  it("ofrece los de siempre, y después los que inventaron", () => {
    expect(offered(songs)).toEqual([...USUAL_THEMES, "Épicas"]);
  });

  it("se pone y se saca con el mismo toque, y sin ninguno no queda nada", () => {
    const one = toggled(undefined, "Navidad");
    expect(one).toEqual(["Navidad"]);
    expect(toggled(one, "Oración")).toEqual(["Navidad", "Oración"]);
    expect(toggled(one, "navidad")).toBeUndefined();
    const full = Array.from({ length: MOST_THEMES }, (_, n) => `Tema ${n}`);
    expect(toggled(full, "Otro más")).toEqual(full);
  });

  it("sabe si una canción es de un tema", () => {
    expect(isAbout({ themes: ["Santa Cena"] }, "santa cena")).toBe(true);
    expect(isAbout({}, "Navidad")).toBe(false);
  });
});
