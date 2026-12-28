import NoSleep from "nosleep.js";

/**
 * Que la pantalla no se apague. Lo normal es pedírselo al navegador, pero solo escucha a las páginas con
 * `https`, y en el wifi de un lugar no hay cómo tenerlo. Esta pieza hace andar un video chiquito, mudo y
 * que no se ve, que logra lo mismo. Hay que llamarla con un toque.
 */
export function stayAwake() {
  const screen = new NoSleep();
  const start = () => {
    screen.enable().catch(() => {
      // Al volver de otra app puede hacer falta un toque más.
      addEventListener("click", start, { once: true });
    });
  };
  start();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") start();
  });
}
