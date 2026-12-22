import type { Page } from "@playwright/test";

/**
 * Pone un medidor en cada lado de la salida de audio, para saber qué se oye sin parlantes. Hay que
 * llamarla antes de abrir la página.
 */
export async function listen(page: Page) {
  await page.addInitScript(() => {
    const sides: AnalyserNode[][] = [];
    type Connect = (to: AudioNode, output?: number, input?: number) => AudioNode;
    const connect = AudioNode.prototype.connect as Connect;
    const measured: Connect = function (this: AudioNode, to, ...rest) {
      if (to instanceof AudioDestinationNode) {
        const splitter = new ChannelSplitterNode(to.context, { numberOfOutputs: 2 });
        connect.call(this, splitter);
        sides.push(
          [0, 1].map((side) => {
            const meter = new AnalyserNode(to.context, { fftSize: 32768 });
            connect.call(splitter, meter, side);
            return meter;
          }),
        );
      }
      return connect.call(this, to, ...rest);
    };
    AudioNode.prototype.connect = measured as typeof AudioNode.prototype.connect;
    Object.assign(globalThis, {
      heard: () =>
        [0, 1].map((side) =>
          Math.max(
            ...sides.map((meters) => {
              const samples = new Float32Array(32768);
              meters[side]?.getFloatTimeDomainData(samples);
              return samples.reduce((peak, sample) => Math.max(peak, Math.abs(sample)), 0);
            }),
          ),
        ),
    });
  });
}

/** Lo más fuerte que sonó de cada lado en los últimos tres cuartos de segundo. */
export async function heard(page: Page): Promise<{ left: number; right: number }> {
  const [left = 0, right = 0] = await page.evaluate(() =>
    (globalThis as unknown as { heard: () => number[] }).heard(),
  );
  return { left, right };
}
