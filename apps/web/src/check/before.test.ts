import { describe, expect, it } from "vitest";
import { type Condition, judgeBefore, readSound, type SongState } from "./before";

const ready: Condition = {
  offline: "yes",
  loose: false,
  battery: { level: 0.9, charging: true },
  sound: { volume: 0.95, output: "wired", quiet: true },
  free: 20e9,
  handheld: true,
  spread: null,
  told: null,
};
const songs: SongState[] = [{ title: "Firme" }, { title: "Alba" }];
const worries = (songs: readonly SongState[], change: Partial<Condition> = {}) =>
  judgeBefore(songs, { ...ready, ...change })
    .findings.filter(({ level }) => level !== "ready")
    .map(({ level, title }) => `${level}: ${title}`);

describe("antes de tocar", () => {
  it("con todo bien lo dice, y muestra qué miró", () => {
    const { level, headline, findings } = judgeBefore(songs, ready);
    expect([level, headline]).toEqual(["ready", "Está todo listo"]);
    expect(findings.map(({ title }) => title)).toEqual([
      "Las 2 canciones están enteras",
      "Funciona sin internet",
      "Enchufado, con 90\u00a0% de batería",
      "Sale por el cable",
      "Volumen del equipo: 95\u00a0%",
      "Los avisos no van a sonar",
    ]);
  });

  it("si eligieron avisarle a otro programa, mira que esté conectado", () => {
    expect(worries(songs, { told: { to: "Proyector", there: true } })).toEqual([]);
    expect(worries(songs, { told: { to: "Proyector", there: false } })).toEqual([
      "careful: No se ve Proyector",
    ]);
  });

  it("sin una canción o sin una pista, no está listo", () => {
    expect(judgeBefore([{ title: "Firme", absent: true }], ready).level).toBe("no");
    expect(worries([{ title: "Firme", lost: 1 }, { title: "Alba" }])).toEqual([
      "no: «Firme» perdió una pista",
    ]);
    expect(
      worries([
        { title: "Firme", lost: 2 },
        { title: "Alba", lost: 3 },
        { title: "Eco", absent: true },
      ]),
    ).toEqual(["no: «Eco» no está en este equipo", "no: «Firme» y «Alba» perdieron 5 pistas"]);
  });

  it("avisa de las que todavía se están preparando o quedaron sin revisar", () => {
    expect(
      worries([
        { title: "Firme", making: true },
        { title: "Alba", failed: "Falta lugar." },
        { title: "Eco", unready: "Falta el tempo" },
      ]),
    ).toEqual([
      "careful: «Alba» no se pudo preparar en ese tono o tempo",
      "careful: «Firme» se está preparando",
      "careful: «Eco» quedó sin revisar",
    ]);
  });

  it("mira la batería, y si no se sabe lo recuerda", () => {
    expect(worries(songs, { battery: { level: 0.43, charging: false } })).toEqual([
      "careful: Batería: 43\u00a0%, sin enchufar",
    ]);
    expect(worries(songs, { battery: { level: 0.1, charging: true } })).toEqual([]);
    expect(worries(songs, { battery: null })).toEqual(["tip: Fijate en la batería"]);
  });

  it("en Android dice qué está mal con el sonido, y en los demás qué mirar", () => {
    const sound = { volume: 0.4, output: "bluetooth", quiet: false } as const;
    expect(worries(songs, { sound })).toEqual([
      "careful: Está saliendo por Bluetooth",
      "careful: El volumen del equipo está en 40\u00a0%",
      "careful: Activá «No molestar»",
    ]);
    const others = worries(songs, { sound: null });
    expect(others).toEqual(["tip: Subí el volumen casi al máximo", "tip: Activá «No molestar»"]);
    // Son para recordar: no ponen en duda lo demás.
    expect(judgeBefore(songs, { ...ready, sound: null }).level).toBe("ready");
    expect(worries(songs, { sound: null, handheld: false })).toEqual([
      "tip: Subí el volumen casi al máximo",
    ]);
  });

  it("avisa si la app no está guardada, o si el equipo puede borrarla", () => {
    expect(worries(songs, { offline: "no", loose: true, free: 50e6 })).toEqual([
      "careful: Todavía no se puede usar sin internet",
      "careful: Agregala a la pantalla de inicio",
      "careful: Queda muy poco lugar",
    ]);
  });

  it("sin canciones no dice nada de ellas", () => {
    expect(judgeBefore([], ready).findings[0]?.title).toBe("Funciona sin internet");
  });

  it("entiende lo que cuenta Android, y a lo que no entiende no le hace caso", () => {
    expect(readSound("90 wired quiet")).toEqual({ volume: 0.9, output: "wired", quiet: true });
    expect(readSound("0 speaker loud")).toEqual({ volume: 0, output: "speaker", quiet: false });
    for (const text of ["", "90", "90 cable quiet", "NaN wired quiet"]) {
      expect(readSound(text)).toBeNull();
    }
  });
});
