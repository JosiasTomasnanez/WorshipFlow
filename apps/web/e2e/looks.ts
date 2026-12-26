/** Cómo se mira una pantalla: si entra todo, si se lee entero y si la letra va lo más grande que puede. */
import type { Locator, Page } from "@playwright/test";

/** Celu chico con la barra del navegador, sin ella, celu común, acostado, tablet y notebook. */
export const SIZES = [
  [360, 560],
  [360, 640],
  [360, 780],
  [402, 714],
  [667, 331],
  [844, 390],
  [962, 529],
  [1024, 768],
  [1366, 620],
  [1366, 768],
] as const;

/**
 * Frases que quedaron en varios pedazos de texto. A la vista no se nota, pero un iPhone las lee como
 * cosas sueltas: «Compás», «2», «de», «4».
 */
export const broken = (page: Page) =>
  page.locator("main *").evaluateAll((all) => {
    const says = (node: Node | null) => node instanceof Text && node.data.trim() !== "";
    return all
      .filter((one) => !one.closest("[aria-hidden]"))
      .filter((one) => [...one.childNodes].some((node) => says(node) && says(node.nextSibling)))
      .map((one) => one.textContent);
  });

/** Nombres de partes, de pistas o de botones que no se leen enteros. */
export const cut = (page: Page) =>
  page.locator("main [lang=es], main [data-name]").evaluateAll((names) => {
    // Con que falte un pedacito de punto ya salen los puntos suspensivos, y `scrollWidth` redondea.
    const dotted = (name: Element) => {
      if (getComputedStyle(name).textOverflow !== "ellipsis") return false;
      const text = document.createRange();
      text.selectNodeContents(name);
      return text.getBoundingClientRect().width - name.getBoundingClientRect().width > 0.05;
    };
    return (
      names
        // Un botón que en esta pantalla va en otro lado no ocupa nada.
        .filter((n) => n.clientWidth > 0)
        .filter(
          (n) =>
            dotted(n) || n.scrollWidth > n.clientWidth || n.scrollHeight >= n.clientHeight * 1.3,
        )
        .map((name) => name.textContent)
    );
  });

/** Cuántas partes del mapa tienen lugar para su onda, pero no la muestran. */
export const bare = (map: Locator) =>
  map
    .getByRole("button")
    .evaluateAll(
      (parts) =>
        parts.filter((part) => part.clientHeight >= 44 && !part.querySelector("path[d^=M]")).length,
    );

/** Si la letra entra entera en su lugar, y si un poco más grande seguiría entrando. */
export const lyrics = (page: Page) =>
  page.locator("main section [data-columns]").evaluate((box: HTMLElement) => {
    const size = Number.parseFloat(box.style.fontSize);
    const fits = (more: number) => {
      box.style.fontSize = `${size + more}px`;
      return box.scrollHeight <= box.clientHeight && box.scrollWidth <= box.clientWidth;
    };
    const larger = fits(2);
    return { whole: fits(0), larger };
  });

/** Lo que se sale por el costado de la pantalla. Lo que se desliza a propósito, y los discos, que se asoman, no. */
export const spilled = (page: Page) =>
  page.locator("main").evaluate((main) => {
    const slides = (one: Element | null): boolean =>
      one !== null &&
      one !== main &&
      (/auto|scroll/.test(getComputedStyle(one).overflowX) || slides(one.parentElement));
    const { scrollWidth, clientWidth } = document.documentElement;
    return [...main.querySelectorAll("*")]
      .filter((one) => !one.closest("svg, canvas, .disc, [aria-hidden=true]"))
      .filter((one) => {
        const { left, right, width, height } = one.getBoundingClientRect();
        return width > 0 && height > 0 && (right > innerWidth + 1 || left < -1);
      })
      .filter((one) => !slides(one.parentElement))
      .map((one) => `${one.tagName} ${one.textContent?.slice(0, 40)}`)
      .concat(scrollWidth > clientWidth ? [`La pantalla mide ${scrollWidth}`] : []);
  });
