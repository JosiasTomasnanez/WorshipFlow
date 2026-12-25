/** Si dos pantallas muestran lo mismo a la vez. */
import type { Page } from "@playwright/test";

/** A qué hora cambia de compás lo que se ve en esa página, mirándola un rato. En milisegundos. */
const changes = (page: Page, time: number) =>
  page.evaluate(async (time) => {
    const found: { bar: string; at: number }[] = [];
    const until = performance.now() + time;
    let last = "";
    while (performance.now() < until) {
      await new Promise(requestAnimationFrame);
      const [bar = last] =
        /Compás \d+ de \d+/.exec(document.querySelector("main")?.textContent ?? "") ?? [];
      if (last && bar !== last) found.push({ bar, at: performance.timeOrigin + performance.now() });
      last = bar;
    }
    return found;
  }, time);

/** Cuánto le lleva el reloj de esa página al de acá. Vale la vuelta más corta, que es la que menos erra. */
async function ahead(page: Page): Promise<number> {
  let shortest = Number.POSITIVE_INFINITY;
  let found = 0;
  for (let times = 0; times < 20; times++) {
    const sent = performance.now();
    const there = await page.evaluate(() => performance.timeOrigin + performance.now());
    const back = performance.now();
    if (back - sent >= shortest) continue;
    shortest = back - sent;
    found = there - (sent + back) / 2;
  }
  return found;
}

/**
 * Cuánto después que la primera cambia de compás la segunda, en milisegundos y de menor a mayor. Si va
 * adelantada, es negativo. Hay uno por cada compás que se vio empezar en las dos.
 */
export async function apart(first: Page, second: Page, time: number): Promise<number[]> {
  const [here, there] = [await ahead(first), await ahead(second)];
  const [one, other] = await Promise.all([changes(first, time), changes(second, time)]);
  return one
    .flatMap(({ bar, at }) => {
      const gaps = other
        .filter((change) => change.bar === bar)
        .map((change) => Math.round(change.at - there - (at - here)))
        .sort((a, b) => Math.abs(a) - Math.abs(b));
      return gaps.slice(0, 1);
    })
    .sort((a, b) => a - b);
}
