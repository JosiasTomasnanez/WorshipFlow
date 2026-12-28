import type { Page } from "@playwright/test";

/**
 * Pone un medidor en cada canal de la salida de audio, para saber qué se oye sin parlantes. Hay que
 * llamarla antes de abrir la página. Con más de dos canales, el equipo dice tener una consola enchufada.
 */
export async function listen(page: Page, outputs = 2) {
  await page.addInitScript((outputs) => {
    if (outputs > 2) {
      // El de verdad no deja pedir más canales de los que hay.
      const chosen = new WeakMap<object, number>();
      Object.defineProperties(AudioDestinationNode.prototype, {
        maxChannelCount: { get: () => outputs },
        channelCount: {
          get(this: object) {
            return chosen.get(this) ?? 2;
          },
          set(this: object, count: number) {
            chosen.set(this, count);
          },
        },
      });
    }
    const every = Array.from({ length: outputs }, (_, channel) => channel);
    const sides: AnalyserNode[][] = [];
    type Connect = (to: AudioNode, output?: number, input?: number) => AudioNode;
    const connect = AudioNode.prototype.connect as Connect;
    const measured: Connect = function (this: AudioNode, to, ...rest) {
      if (to instanceof AudioDestinationNode) {
        const splitter = new ChannelSplitterNode(to.context, { numberOfOutputs: outputs });
        connect.call(this, splitter);
        sides.push(
          every.map((side) => {
            const meter = new AnalyserNode(to.context, { fftSize: 32768 });
            connect.call(splitter, meter, side);
            return meter;
          }),
        );
      }
      return connect.call(this, to, ...rest);
    };
    AudioNode.prototype.connect = measured as typeof AudioNode.prototype.connect;
    /** Cuánto suena una nota en un pedazo de sonido. Se apagan las puntas para que no ensucien a las de al lado. */
    const strength = (samples: Float32Array, rate: number, hertz: number) => {
      const turn = (2 * Math.PI * hertz) / rate;
      let [across, up] = [0, 0];
      for (const [n, sample] of samples.entries()) {
        const faded = sample * (1 - Math.cos((2 * Math.PI * n) / samples.length));
        across += faded * Math.cos(turn * n);
        up += faded * Math.sin(turn * n);
      }
      return (2 * Math.hypot(across, up)) / samples.length;
    };
    /** Las que se pararon guardan lo último que sonó. */
    const running = () => sides.filter(([left]) => left?.context.state === "running");
    Object.assign(globalThis, {
      strengths: (notes: number[]) =>
        notes.map((hertz) =>
          Math.max(
            0,
            ...running()
              .flat()
              .map((meter) => {
                const samples = new Float32Array(32768);
                meter.getFloatTimeDomainData(samples);
                return strength(samples, meter.context.sampleRate, hertz);
              }),
          ),
        ),
      heard: () =>
        every.map((side) =>
          Math.max(
            0,
            ...running().map((meters) => {
              const samples = new Float32Array(32768);
              meters[side]?.getFloatTimeDomainData(samples);
              return samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
            }),
          ),
        ),
    });
  }, outputs);
}

/**
 * Cuál de estas notas suena más, de lo que se oyó en los últimos tres cuartos de segundo. Ninguna, si no llegan a
 * `least`: un instrumento de verdad reparte su fuerza en muchas.
 */
export async function loudest<T extends string>(
  page: Page,
  notes: Record<T, number>,
  least = 0.02,
) {
  const names = Object.keys(notes) as T[];
  const strengths = await page.evaluate(
    (hertz) =>
      (globalThis as unknown as { strengths: (hertz: number[]) => number[] }).strengths(hertz),
    names.map((name) => notes[name]),
  );
  const most = Math.max(...strengths);
  return most > least ? names[strengths.indexOf(most)] : undefined;
}

/** Lo más fuerte que sonó en cada canal en los últimos tres cuartos de segundo. */
const channels = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { heard: () => number[] }).heard());

export async function heard(page: Page): Promise<{ left: number; right: number }> {
  const [left = 0, right = 0] = await channels(page);
  return { left, right };
}

/** Los canales de la consola en los que suena algo, contados desde uno. */
export const sounding = async (page: Page) =>
  (await channels(page)).flatMap((peak, channel) => (peak > 0.001 ? [channel + 1] : []));
