import { describe, expect, it } from "vitest";
import { label, recording, sharedTitle, trackNames } from "./names";

describe("lo que dice el nombre de un ZIP", () => {
  it.each([
    [
      "Cuan Grande Es Dios - Coro Unido - D - 74bpm.zip",
      "Cuan Grande Es Dios",
      "Coro Unido",
      "D",
      74,
    ],
    ["Digno (E) 72,5 BPM.zip", "Digno", "", "E", 72.5],
    ["Multitrack - Digno.zip", "Digno", "", null, null],
    ["Digno_de_gloria_multitrack.zip", "Digno de gloria", "", null, null],
    ["cuan-grande-es-dios.zip", "Cuan grande es dios", "", null, null],
    ["CuanGrandeEsDios-CoroUnido-Db-76.00.zip", "Cuan Grande Es Dios", "Coro Unido", "Db", 76],
    ["SANTO POR SIEMPRE [Fa#m] [Stems WAV 48kHz 24bit].zip", "Santo por Siempre", "", "F#m", null],
    ["Vive en mí.zip", "Vive en mí", "", null, null],
    ["Vive en mí - Mi - 72bpm.zip", "Vive en mí", "", "E", 72],
    ["Digno en Bb.zip", "Digno", "", "Bb", null],
    ["Digno tono Sol.zip", "Digno", "", "G", null],
    ["Digno - Key of A - 140 BPM", "Digno", "", "A", 140],
    ["Digno-20261223T101500Z-1-001", "Digno", "", null, null],
    ["Digno (1).zip", "Digno", "", null, null],
    ["10,000 Razones.zip", "10,000 Razones", "", null, null],
    ["Canción 23.zip", "Canción 23", "", null, null],
    ["Pistas/Digno.zip", "Digno", "", null, null],
    ["Archivo vivo.zip", "Archivo vivo", "", null, null],
    // Estos no hablan de la canción.
    ["Multitrack.zip", "", "", null, null],
    ["Multitracks 74bpm.zip", "", "", null, 74],
    ["drive-download-20261223T101500Z-1-001.zip", "", "", null, null],
    ["descarga (2).zip", "", "", null, null],
    ["Archivo comprimido.zip", "", "", null, null],
    ["Nueva carpeta.zip", "", "", null, null],
    ["DOC-20261223-WA0012.zip", "", "", null, null],
    ["AUD-20261223-WA0004.mp3", "", "", null, null],
    ["WhatsApp Audio 2026-12-23 at 10.15.00.mp3", "", "", null, null],
  ])("%s", (name, title, credits, key, bpm) => {
    expect(label(name)).toEqual({ title, credits, key, bpm });
  });
});

describe("cómo se llama una grabación entera", () => {
  it.each([
    ["Coro Unido - Digno.mp3", "Digno", "Coro Unido"],
    ["01 - Coro Unido - Digno.mp3", "Digno", "Coro Unido"],
    ["Coro_Unido_-_Digno_320kbps.mp3", "Digno", "Coro Unido"],
    ["Coro Unido - Digno (Video Oficial) [HD].mp3", "Digno", "Coro Unido"],
    ["pagina.com - Coro Unido - Digno (Letra).mp3", "Digno", "Coro Unido"],
    ["Coro Unido - Digno (feat. Otro).mp3", "Digno", "Coro Unido · feat. Otro"],
    ["07 Digno.mp3", "Digno", ""],
    ["7 Veces.mp3", "7 Veces", ""],
    ["10,000 Razones.mp3", "10,000 Razones", ""],
    ["Santo, Santo, Santo.mp3", "Santo, Santo, Santo", ""],
    // Lo que sigue al guion no es el nombre.
    ["Digno - En vivo.mp3", "Digno", "En vivo"],
    ["Digno - Letra.mp3", "Digno", ""],
    // Así se llaman los multitracks.
    ["Digno - Coro Unido - D - 72bpm.mp3", "Digno", "Coro Unido"],
  ])("%s", (name, title, credits) => {
    expect(recording(name)).toMatchObject({ title, credits });
  });

  it.each([
    ["pista.mp3", "Digno (En Vivo)", "Coro Unido", "Digno", "Coro Unido · En Vivo"],
    ["pista.mp3", "Coro Unido - Digno (Video Oficial)", "Coro Unido", "Digno", "Coro Unido"],
    ["Digno - Coro Unido.mp3", "", "Coro Unido", "Digno", "Coro Unido"],
    ["Coro Unido - Digno.mp3", "Track 1", "Unknown Artist", "Digno", "Coro Unido"],
    ["Coro Unido - Digno.mp3", "www.pagina.com", "", "Digno", "Coro Unido"],
  ])("%s, con «%s» de «%s» anotado", (name, title, artist, called, credits) => {
    expect(recording(name, { title, artist })).toMatchObject({ title: called, credits });
  });

  it("el tono y el tempo los dice el nombre del archivo", () => {
    const tags = { title: "Digno", artist: "Coro Unido" };
    expect(recording("Digno - D - 72bpm.mp3", tags)).toMatchObject({ key: "D", bpm: 72 });
  });
});

describe("cómo se llama cada pista", () => {
  const cases: [string, string[], string[]][] = [
    ["sin el número", ["01 Click.wav", "02 Guía.wav", "03 Bajo.wav"], ["Click", "Guía", "Bajo"]],
    [
      "sin el nombre de la canción",
      ["Digno - Click.wav", "Digno - EG 1.wav", "Digno - EG 2.wav"],
      ["Click", "EG 1", "EG 2"],
    ],
    [
      "sin lo que se repite atrás",
      ["Click_D_74bpm.wav", "Bajo_D_74bpm.wav", "Coros_D_74bpm.wav"],
      ["Click", "Bajo", "Coros"],
    ],
    ["con lo que las distingue", ["EG 1.wav", "EG 2.wav", "EG 3.wav"], ["EG 1", "EG 2", "EG 3"]],
    ["12 cuerdas no es un número", ["Bajo.wav", "12 Cuerdas.wav"], ["Bajo", "12 Cuerdas"]],
    ["sin gritar", ["KICK IN.wav", "BGV ALTO.wav"], ["Kick IN", "BGV Alto"]],
    ["si se repiten", ["a/L.wav", "b/L.wav", "b/R.wav"], ["A L", "B L", "R"]],
    ["dos iguales", ["Bajo.wav", "Bajo.mp3"], ["Bajo", "Bajo (2)"]],
    ["sin nombre", ["01.wav", "02.wav", "03.wav"], ["Pista 01", "Pista 02", "Pista 03"]],
  ];
  it.each(cases)("%s", (_, files, names) => {
    expect(trackNames(files)).toEqual(names);
  });

  it("si se sabe el título, se saca", () => {
    expect(trackNames(["Canción de paz Piano.wav", "Bajo.wav"], "Cancion de Paz")).toEqual([
      "Piano",
      "Bajo",
    ]);
  });
});

describe("el título de unas pistas sueltas", () => {
  it("es lo que se repite adelante", () => {
    const files = ["Digno de gloria - Click.wav", "Digno de gloria - Bajo.wav"];
    expect(sharedTitle([...files, "Digno de gloria - Piano.wav"])).toBe("Digno de gloria");
    expect(sharedTitle(["Click.wav", "Bajo.wav", "Piano.wav"])).toBe("");
    expect(sharedTitle(["EG 1.wav", "EG 2.wav", "EG 3.wav"])).toBe("");
  });
});
