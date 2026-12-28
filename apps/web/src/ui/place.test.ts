import { describe, expect, it } from "vitest";
import { goesBack, placeOf } from "./place";

const back = (before: string, after: string) => goesBack(placeOf(before), placeOf(after));

describe("dónde se está", () => {
  it("dice la pantalla, qué se abrió y desde dónde", () => {
    expect(placeOf("")).toEqual({ screen: "", id: "", from: "" });
    expect(placeOf("#tocar/1a2b")).toEqual({ screen: "tocar", id: "1a2b", from: "" });
    expect(placeOf("#ajustar/1a2b/repertorio/3c4d")).toEqual({
      screen: "ajustar",
      id: "1a2b",
      from: "repertorio/3c4d",
    });
  });

  it("al inicio siempre se vuelve, y desde el inicio siempre se entra", () => {
    expect(back("#tocar/1a2b", "")).toBe(true);
    expect(back("#tocar/1a2b", "#inicio")).toBe(true);
    expect(back("", "#tocar/1a2b")).toBe(false);
    expect(back("#inicio", "#repertorios")).toBe(false);
  });

  it("a la que la abrió también se vuelve", () => {
    expect(back("#ajustar/1a2b/repertorio/3c4d", "#repertorio/3c4d")).toBe(true);
    expect(back("#ajustar/1a2b/repertorio/3c4d", "#repertorio/otro")).toBe(false);
    expect(back("#repertorio/3c4d", "#ajustar/1a2b/repertorio/3c4d")).toBe(false);
    expect(back("#ajustar/1a2b", "#tocar/1a2b")).toBe(false);
  });
});
