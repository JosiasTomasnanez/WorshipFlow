import { describe, expect, it } from "vitest";
import { type Meaning, meaningInList, meaningOf } from "./names";

const short = (meaning: Meaning | null) =>
  meaning && [meaning.family, meaning.number].filter((one) => one !== null).join(" ");

describe("los nombres de las partes", () => {
  it("en castellano, en inglés y en portugués", () => {
    for (const [family, names] of Object.entries({
      intro: "Intro, Introducción, INTRODUÇÃO, Entrada",
      verse: "Verso, Estrofa, verse, Estrofe",
      pre_chorus: "Pre coro, Pre-Coro, PRECORO, Pre-Chorus, Pré-refrão, Sub coro",
      chorus: "Coro, CORO, Estribillo, Refrán, Refrão, Chorus, Último coro, Coro final, Coro suave",
      post_chorus: "Post coro, Post-Chorus",
      bridge: "Puente, Ponte, Bridge",
      instrumental: "Instrumental, Interludio, Interlude, Turnaround, Puente instrumental",
      solo: "Solo, Solo de guitarra, Guitar solo",
      free: "Espontáneo, Ministración",
      tag: "Tag",
      end: "Final, Fin, Outro, Ending, Coda, Salida, Cierre, Gran final",
    })) {
      for (const name of names.split(", ")) expect(short(meaningOf(name)), name).toBe(family);
    }
  });

  it("con su número, como lo escriban", () => {
    for (const [name, meaning] of [
      ...[["Verso 1", "verse 1"] as const, ["Verso1", "verse 1"] as const],
      ...[["VERSO II", "verse 2"] as const, ["Verso iv", "verse 4"] as const],
      ...[["Estrofa nº 3", "verse 3"] as const, ["Verse 12", "verse 12"] as const],
      ...[["Coro A", "chorus 1"] as const, ["Coro B", "chorus 2"] as const],
      ...[["Verso 1 y 2", "verse 1"] as const, ["Puente 2 suave", "bridge 2"] as const],
    ]) {
      expect(short(meaningOf(name)), name).toBe(meaning);
    }
  });

  it("un renglón de la letra no es un nombre", () => {
    for (const row of [
      ...["Puente de amor", "Final del camino", "Coro de ángeles", "Solo tú", "Solo a ti"],
      ...["Verso a verso", "Entrada al cielo", "Mi canción", "Fin de mi dolor", "Tu coro", ""],
      ...["Vuelta", "Todos", "Oh oh", "La la la", "Coro y puente"],
    ]) {
      expect(meaningOf(row), row).toBeNull();
    }
  });

  it("abreviados, solo en una lista", () => {
    for (const [name, meaning] of [
      ...[["V1", "verse 1"] as const, ["v", "verse"] as const, ["Est 2", "verse 2"] as const],
      ...[
        ["PC", "pre_chorus"] as const,
        ["Pre", "pre_chorus"] as const,
        ["C2", "chorus 2"] as const,
      ],
      ...[["B", "bridge"] as const, ["Pte", "bridge"] as const, ["Inst", "instrumental"] as const],
      ...[["E1", "verse 1"] as const, ["E", "end"] as const, ["Coro", "chorus"] as const],
    ]) {
      expect(short(meaningInList(name)), name).toBe(meaning);
      if (name !== "Coro") expect(meaningOf(name), name).toBeNull();
    }
    expect(meaningInList("Amén")).toBeNull();
  });
});
