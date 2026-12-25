import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Arrangement, arranged, recorded } from "./arrangement";
import { demoSong } from "./demo";
import {
  AS_RECORDED,
  described,
  factsIn,
  inManner,
  isFar,
  savedManner,
  saveManner,
  speedTo,
} from "./manner";

const song = demoSong("full");
/** De 84 a 90 golpes por minuto, un tono más abajo. */
const FASTER = { shift: -2, speed: speedTo(84, 90) };
const other = inManner(song, FASTER);

describe("la misma canción en otro tono y a otro tempo", () => {
  it("cambia el tono, el tempo y lo que dura, y sigue siendo la misma", () => {
    expect(other).toMatchObject({ id: song.id, title: song.title, key: "C" });
    expect(other.tempo).toBeCloseTo(90, 3);
    expect(other.timeline.length).toBe(Math.round(song.timeline.length / FASTER.speed));
    expect(other.sections.map(({ bars, name }) => [bars, name])).toEqual(
      song.sections.map(({ bars, name }) => [bars, name]),
    );
    // Los dibujos no se vuelven a hacer: son los mismos compases.
    expect(other.sections[1]?.wave).toBe(song.sections[1]?.wave);
  });

  it("como se grabó es la misma, sin copiar nada", () => {
    expect(inManner(song, AS_RECORDED)).toBe(song);
  });

  it("los acordes acompañan al tono, arriba de cada parte y adentro de la letra", () => {
    const chords = (of: typeof song) => of.sections.flatMap((section) => section.chords).join(" ");
    expect(chords(song)).toMatch(/\bD\b/);
    expect(chords(other)).not.toMatch(/F#|C#/);
    const line = (of: typeof song) => of.sections[1]?.lines[0]?.text ?? "";
    const words = (text: string) => text.replace(/\[[^\]]*\]/g, "");
    expect(words(line(other))).toBe(words(line(song)));
    expect(line(other)).toContain("[C]");
  });

  it("cada golpe sigue siendo un golpe entero, y cada parte empieza en uno", () => {
    const beats = other.timeline.beats.map(({ frame }) => frame);
    expect(beats.every(Number.isInteger)).toBe(true);
    const beat = (60 / 90) * other.timeline.sampleRate;
    const gaps = beats.slice(1).map((frame, index) => frame - (beats[index] as number));
    // La cuenta va con seis decimales: por golpe no llega a un cuadro de diferencia.
    expect(gaps.every((gap) => Math.abs(gap - beat) <= 1.1)).toBe(true);
    // El final de la última parte es donde iría el golpe que ya no está.
    const places = new Set([...beats, other.sections.at(-1)?.end]);
    for (const [n, { start, end }] of other.sections.entries()) {
      expect(places.has(start)).toBe(true);
      expect(other.sections[n + 1]?.start ?? end).toBe(end);
    }
    for (const { start, early } of other.timeline.sections) {
      expect(places.has(start - early)).toBe(true);
    }
  });

  it("sigue sabiendo si termina antes que la grabación", () => {
    const { timeline } = song;
    const sections = timeline.sections.map((entry, n) =>
      n === 7 ? { ...entry, turns: true } : entry,
    );
    const short = inManner({ ...song, timeline: { ...timeline, sections } }, FASTER);
    expect(short.timeline.sections.flatMap(({ turns }, n) => (turns ? [n] : []))).toEqual([7]);
  });

  it("se la puede armar igual que a la grabada", () => {
    // Se saltea una parte, se repite otra, y en el medio queda el click.
    const arrangement: Arrangement = { ...recorded(song), order: [0, 1, 3, 3, "click", 2, 7] };
    const same = arranged(song, arrangement);
    const moved = arranged(other, arrangement);
    expect(moved.sections.map(({ name }) => name)).toEqual(same.sections.map(({ name }) => name));
    expect(moved.timeline.cuts).toHaveLength(same.timeline.cuts.length);
    for (const [n, cut] of moved.timeline.cuts.entries()) {
      const was = same.timeline.cuts[n] ?? { at: 0, from: 0 };
      expect(Math.abs(cut.from - was.from / FASTER.speed)).toBeLessThanOrEqual(1);
    }
    const bars = ({ sections }: typeof song) => sections.map((section) => section.bars);
    expect(bars(moved)).toEqual(bars(same));
  });
});

describe("cuánto hay que acelerarla", () => {
  it("sale del tempo que se quiere", () => {
    expect(speedTo(72, 75)).toBe(1.041667);
    expect(speedTo(72, 72)).toBe(1);
    // Grabada a 71,8 se la muestra como 72: elegir 72 es dejarla como está.
    expect(speedTo(71.8, 72)).toBe(1);
    // Con seis decimales, después de diez minutos el error no se oye.
    expect(Math.abs((600 * 75) / 72 - 600 * speedTo(72, 75))).toBeLessThan(0.001);
  });

  it("no pasa de lo que se puede hacer sin que se arruine", () => {
    expect(speedTo(100, 200)).toBe(1.25);
    expect(speedTo(100, 20)).toBe(0.8);
  });
});

it("el tono, el tempo y la duración que se muestran son los de esa manera", () => {
  const recorded = { key: "D", tempo: 71.5, seconds: 300 };
  expect(factsIn(recorded, { shift: -2, speed: speedTo(71.5, 75) })).toEqual({
    ...{ key: "C", tempo: 75 },
    seconds: expect.closeTo(286, 1),
  });
  expect(factsIn(recorded, AS_RECORDED)).toEqual({ ...recorded, tempo: 72 });
});

it("se dice como lo diría un músico", () => {
  expect(described(AS_RECORDED)).toBe("como se grabó");
  expect(described({ shift: -2, speed: 1 })).toBe("un tono más abajo que la grabación");
  expect(described({ shift: 1, speed: 1 })).toBe("medio tono más arriba que la grabación");
  expect(described({ shift: 0, speed: 1.05 })).toBe("más rápida que la grabación");
  expect(described({ shift: -3, speed: 0.95 })).toBe(
    "un tono y medio más abajo y más lenta que la grabación",
  );
});

it("avisa cuando ya se aleja mucho de la grabación", () => {
  expect(isFar({ shift: 3, speed: 1.1 })).toBe(false);
  expect(isFar({ shift: -4, speed: 1 })).toBe(true);
  expect(isFar({ shift: 0, speed: 0.89 })).toBe(true);
});

describe("la del himno se guarda en el equipo", () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    });
  });

  it("y vuelve igual", () => {
    expect(savedManner("himno")).toEqual(AS_RECORDED);
    saveManner("himno", { shift: -2, speed: 1.05 });
    expect(savedManner("himno")).toEqual({ shift: -2, speed: 1.05 });
    saveManner("himno", AS_RECORDED);
    expect(kept.size).toBe(0);
  });

  it("si lo guardado no sirve, va como se grabó", () => {
    for (const wrong of [{ shift: 40, speed: 1 }, { shift: 0.5, speed: 1 }, { shift: 1 }, 7, []]) {
      kept.set("tono himno", JSON.stringify(wrong));
      expect(savedManner("himno")).toEqual(AS_RECORDED);
    }
  });
});
