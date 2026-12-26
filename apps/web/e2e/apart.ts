/** Si dos pantallas muestran lo mismo a la vez. */
import type { Page } from "@playwright/test";

interface Change {
  bar: string;
  at: number;
  /** Desde cuándo podía haber cambiado sin que se viera: entre un dibujo y otro no hay cómo saberlo. */
  since: number;
}

/** A qué hora cambia de compás lo que se ve en esa página, mirándola un rato. En milisegundos. */
export const changes = (page: Page, time: number) =>
  page.evaluate(async (time) => {
    const found: Change[] = [];
    const until = performance.now() + time;
    let last = "";
    let before = performance.now();
    let since = before;
    while (performance.now() < until) {
      await new Promise(requestAnimationFrame);
      const [bar = last] =
        /Compás \d+ de \d+/.exec(document.querySelector("main")?.textContent ?? "") ?? [];
      const now = performance.now();
      const { timeOrigin } = performance;
      if (last && bar !== last)
        found.push({ bar, at: timeOrigin + now, since: timeOrigin + since });
      // Lo que se calculó en un dibujo a veces se ve recién en el que sigue.
      [last, since, before] = [bar, before, now];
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

/** Cuánto se llevan dos pantallas al empezar un compás, en milisegundos. */
export interface Gap {
  /** Cuánto después que la primera cambió la segunda. Si va adelantada, es negativo. */
  seen: number;
  /** Lo que queda sin contar lo que la primera tarda entre un dibujo y otro. */
  unexplained: number;
}

/** De menor a mayor, uno por cada compás que se vio empezar en las dos. */
export async function apart(first: Page, second: Page, time: number): Promise<Gap[]> {
  const [here, there] = [await ahead(first), await ahead(second)];
  const [one, other] = await Promise.all([changes(first, time), changes(second, time)]);
  return one
    .flatMap(({ bar, at, since }) => {
      const gaps = other
        .filter((change) => change.bar === bar)
        .map((change): Gap => {
          const seen = Math.round(change.at - there - (at - here));
          return {
            seen,
            unexplained: seen < 0 ? Math.min(0, seen + Math.round(at - since)) : seen,
          };
        })
        .sort((a, b) => Math.abs(a.seen) - Math.abs(b.seen));
      return gaps.slice(0, 1);
    })
    .sort((a, b) => a.seen - b.seen);
}
