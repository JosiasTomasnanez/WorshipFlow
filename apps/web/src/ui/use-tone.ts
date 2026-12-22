import { useLayoutEffect } from "react";

/**
 * Tiñe la página entera. Va en la raíz, y no en cada pantalla, para que también cambien las barras
 * del navegador: unos toman el color del fondo y otros el de `theme-color`.
 */
export function useTone(tone: string) {
  useLayoutEffect(() => paint(tone), [tone]);
  useLayoutEffect(() => () => paint("base"), []);
}

function paint(tone: string) {
  document.documentElement.dataset.tone = tone;
  const { backgroundColor } = getComputedStyle(document.body);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", backgroundColor);
}
