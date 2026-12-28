import { describe, expect, it } from "vitest";
import type { Tempo } from "../song/grid";
import type { Heard, HeardPulse } from "../song/heard";
import { POINTS, pack, type Track, UNTITLED } from "../song/recording";
import { compose, type Ingredients, needsBand, switchedOn, told } from "./compose";

describe("lo que dicen los nombres", () => {
  it("el del ZIP vale más que los de adentro", () => {
    const found = told("Digno - Autor - D - 72bpm.zip", [
      "Otra cosa/Click.wav",
      "Otra cosa/EG.wav",
    ]);
    expect(found).toEqual({ title: "Digno", credits: "Autor", key: "D", bpm: 72 });
  });

  it("si al ZIP le falta algo, lo pueden decir la carpeta o las pistas", () => {
    const inside = told("Digno.zip", ["Digno (Key of G)/Click 68 bpm.wav", "Digno/EG.wav"]);
    expect([inside.key, inside.bpm]).toEqual([null, 68]);
    const files = ["Digno (Key of G)/Click.wav", "Digno (Key of G)/EG.wav"];
    expect(told("Santo.zip", files)).toMatchObject({ title: "Santo", key: "G" });
  });

  it("si el ZIP tiene un nombre cualquiera, el título es el de la carpeta de adentro", () => {
    for (const name of ["descarga (1).zip", "Multitrack.zip", "drive-download"]) {
      const title = (folder: string) => told(name, [`${folder}Bajo.wav`, `${folder}EG.wav`]).title;
      expect(title("Digno/"), name).toBe("Digno");
      expect(title("Digno/Stems WAV/"), name).toBe("Digno");
    }
    // Si tampoco lo dice nadie, por lo menos se ve cómo se llamaba.
    expect(told("Multitrack.zip", ["Bajo.wav", "EG.wav"]).title).toBe("Multitrack");
  });

  it("con las pistas sueltas, el título es lo que todas repiten", () => {
    expect(told("", ["Digno - Bajo.wav", "Digno - Batería.wav", "Digno - EG.wav"]).title).toBe(
      "Digno",
    );
    expect(told("", ["Bajo.wav", "Batería.wav"]).title).toBe(UNTITLED);
  });

  it("si es un solo archivo, se llama como él", () => {
    expect(told("", ["Autor - Digno.mp3"])).toMatchObject({ title: "Digno", credits: "Autor" });
    expect(told("audio.zip", ["cuan_grande_es.mp3"]).title).toBe("Cuan grande es");
    // El nombre del ZIP lo eligió alguien: vale más.
    expect(told("Santo.zip", ["Autor - Digno.mp3"]).title).toBe("Santo");
    const tags = { title: "Digno de gloria", artist: "Coro Unido" };
    expect(told("", ["pista_final_2.mp3"], tags)).toMatchObject({
      title: "Digno de gloria",
      credits: "Coro Unido",
    });
  });
});

const RATE = 48_000;
const track = (id: string, kind: string): Omit<Track, "on"> => ({
  id,
  kind,
  file: `${id}.flac`,
  name: id,
  damaged: false,
});
/** Suena entre dos momentos. */
const outline = (from: number, to: number) =>
  pack(
    Float32Array.from({ length: 40 * POINTS }, (_, point) => {
      const time = (point + 0.5) / POINTS;
      return time >= from && time < to ? 0.4 : 0;
    }),
  );
const pulse = (news: Partial<Tempo> = {}, beats = 60): HeardPulse => ({
  segments: [{ start: 0, bpm: 120, beatsPerBar: 4, beatUnit: 4, bars: 20, ...news }],
  beats,
  sure: true,
});
const nothing: Heard = { click: null, guide: null, tempo: null, key: null };

/** Dos compases de cuenta y dieciséis de banda, a dos segundos cada uno. */
const song = (heard: Partial<Heard>, news: Partial<Ingredients> = {}) =>
  compose({
    id: "abc",
    added: 1,
    label: { title: "Digno", credits: "Autor", key: null, bpm: null },
    sampleRate: RATE,
    tracks: switchedOn([track("click", "click"), track("bombo", "drums"), track("eg", "guitar")]),
    left: [],
    outlines: [outline(0, 36), outline(4, 36), outline(20, 36)],
    heard: { ...nothing, ...heard },
    ...news,
  });

describe("armar la canción", () => {
  it("toma el tempo del click, y empieza donde entra la banda", () => {
    const own = song({ click: pulse() });
    expect(own.tempoSource).toBe("click");
    expect([own.first, own.bars, own.pickup]).toEqual([2, 16, 0]);
    expect([own.title, own.credits, own.order]).toEqual(["Digno", "Autor", null]);
  });

  it("sin click escucha a la banda, y si tampoco alcanza cree lo que dice el nombre", () => {
    expect(needsBand({ click: pulse() })).toBe(false);
    expect(needsBand({ click: null })).toBe(true);
    // Cuatro golpes sueltos no son un click.
    expect(needsBand({ click: pulse({}, 4) })).toBe(true);
    expect(song({ click: pulse({}, 4), tempo: pulse() }).tempoSource).toBe("music");

    const label = { title: "Digno", credits: "", key: null, bpm: 60 };
    const guessed = song({}, { label });
    expect([guessed.tempoSource, guessed.tempo[0]?.bpm]).toEqual(["guess", 60]);
    // El primer compás empieza con la banda.
    expect(guessed.tempo[0]?.start).toBe(4);
  });

  it("un click en corcheas no toca la canción al doble, si el nombre dice el tempo", () => {
    const label = { title: "Digno", credits: "", key: null, bpm: 60 };
    expect(song({ click: pulse() }, { label }).tempo[0]?.bpm).toBe(60);
    // El nombre redondea: si es el mismo, vale el que se midió.
    const near = { ...label, bpm: 121 };
    expect(song({ click: pulse() }, { label: near }).tempo[0]?.bpm).toBe(120);
  });

  it("el tono del nombre es seguro, y el que se oye puede ser el relativo", () => {
    const key = { key: "D", confidence: 0.8, alternative: "Bm", relativeDoubt: true };
    const heard = song({ click: pulse(), key });
    expect([heard.key, heard.otherKey]).toEqual(["D", "Bm"]);
    const label = { title: "Digno", credits: "", key: "Bm", bpm: null };
    const said = song({ click: pulse(), key }, { label });
    expect([said.key, said.otherKey]).toEqual(["Bm", null]);
    // Sin saberlo queda vacío: no se inventa uno.
    expect(song({ click: pulse() }).key).toBe("");
    // Con el nombre que usa todo el mundo, que es el que está para elegir.
    const sharp = { ...key, key: "D#", alternative: "Cm" };
    expect(song({ click: pulse(), key: sharp }).key).toBe("Eb");
    expect(song({ click: pulse() }, { label: { ...label, key: "A#m" } }).key).toBe("Bbm");
  });

  it("las partes salen de la voz guía, y sin ella de los instrumentos que entran", () => {
    const said = (start: number, group: number) => ({ start, end: start + 1.5, group });
    // Se anuncia un compás antes de cada parte.
    const guide = { phrases: [said(2, 0), said(10, 1), said(18, 0), said(26, 1)] };
    const spoken = song({ click: pulse(), guide });
    expect(spoken.partsSource).toBe("voice");
    expect(spoken.parts.map(({ bar, name }) => [bar, name])).toEqual([
      [0, "Parte A"],
      [4, "Parte B"],
      [8, "Parte A"],
      [12, "Parte B"],
    ]);

    const played = song({ click: pulse() });
    expect(played.partsSource).toBe("ear");
    expect(played.parts.map(({ bar }) => bar)).toEqual([0, 8]);
  });
});

describe("qué pistas se abren para tocar", () => {
  it("todas menos el click, que lo hace la app", () => {
    const tracks = ["click", "guide", "drums", "reference"].map((kind) => track(kind, kind));
    expect(switchedOn(tracks).map(({ on }) => on)).toEqual([false, true, true, true]);
  });
});
