/** Los cortes que se cuentan tocando, y lo que hace la app con ellos. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isAmple, setAmple } from "../audio/reserve";
import { CutWatch, cutHistory } from "./cuts";

const store = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => store.set(key, value),
  removeItem: (key: string) => store.delete(key),
});

let now = 0;
let watch: CutWatch;
/** Una canción que suena por una salida que puede atrasarse. */
let song: { context: AudioContext; dropouts: number };
let late = 0;

const speaker = (baseLatency = 0.02) => {
  const context = { state: "running", baseLatency };
  const step = Math.max(baseLatency, 0.003);
  Object.defineProperty(context, "currentTime", {
    get: () => Math.floor((now - late) / step) * step,
  });
  return context as unknown as AudioContext;
};

beforeEach(() => {
  store.clear();
  [now, late] = [100, 0];
  vi.spyOn(performance, "now").mockImplementation(() => now * 1000);
  watch = new CutWatch();
  song = { context: speaker(), dropouts: 0 };
});

/** Pasa el tiempo, mirando como lo hace la pantalla. */
function play(seconds: number, heard: typeof song | null = song, looks = 60) {
  for (let left = seconds * looks; left > 0; left--) {
    now += 1 / looks;
    watch.look(heard);
  }
}

describe("los cortes tocando", () => {
  it("sin cortes no hay nada para contar, y se sabe cuánto se tocó", () => {
    play(60);
    play(1, null);
    expect(watch.news).toBeNull();
    expect(cutHistory()).toMatchObject({ sound: 0, tracks: 0 });
    expect(cutHistory().played).toBeCloseTo(60, 0);
  });

  it("uno suelto queda anotado y no molesta a nadie", () => {
    play(10);
    late += 0.06;
    play(10);
    expect(watch.news).toBeNull();
    expect(cutHistory().sound).toBe(1);
    expect(isAmple()).toBe(false);
  });

  it("con varios avisa, y la próxima vez se prepara más", () => {
    for (let cut = 0; cut < 3; cut++) {
      play(8);
      late += 0.04;
    }
    play(8);
    expect(watch.news).toEqual({ sound: 3, tracks: 0, better: true });
    expect(isAmple()).toBe(true);
    // Con el sonido abierto de nuevo ya está hecho lo que se podía hacer, y se empieza a contar otra vez.
    watch.renew();
    expect(watch.news).toBeNull();
    song = { context: speaker(0.19), dropouts: 0 };
    play(20);
    play(1, null);
    expect(cutHistory()).toMatchObject({ sound: 0, ample: true });
    for (let cut = 0; cut < 2; cut++) {
      play(8);
      late += 0.19;
    }
    play(8);
    expect(watch.news).toEqual({ sound: 2, tracks: 0, better: false });
  });

  it("las pistas que no llegan se cuentan aparte: preparar más sonido no las arregla", () => {
    song.dropouts = 4;
    play(5);
    expect(watch.news).toBeNull();
    song.dropouts = 6;
    play(5);
    expect(watch.news).toEqual({ sound: 0, tracks: 2, better: false });
    expect(isAmple()).toBe(false);
    watch.dismiss();
    expect(watch.news).toBeNull();
    // La canción que viene lleva su propia cuenta.
    play(5, { ...song, dropouts: 0 });
    expect(watch.news).toBeNull();
  });

  it("una llamada, una pausa o el equipo dormido no son cortes", () => {
    play(6);
    const { context } = song;
    Object.assign(context, { state: "interrupted" });
    late += 40;
    now += 40;
    play(2);
    Object.assign(context, { state: "running" });
    play(6);
    play(2, null);
    late += 5;
    play(6);
    // Cerraron la tapa: el reloj del equipo siguió, y el del sonido no.
    late += 600;
    now += 600;
    play(6);
    expect(cutHistory().sound).toBe(0);
  });

  it("con otra app adelante se mira poco, y no inventa", () => {
    play(120, song, 1);
    play(120, { ...song, context: speaker(0.19) }, 4);
    expect(cutHistory().sound).toBe(0);
  });

  it("lo guardado puede ser cualquier cosa", () => {
    for (const odd of ["null", "7", '{"sound":"muchos","played":-3}', "[]", "{"]) {
      store.set("cortes", odd);
      expect(cutHistory()).toEqual({ sound: 0, tracks: 0, played: 0, ample: false });
    }
    setAmple(false);
    expect(store.has("audio: más reserva")).toBe(false);
  });
});
