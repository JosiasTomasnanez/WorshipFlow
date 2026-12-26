/**
 * La entrada con el logo, al abrir la app. Está escrita en `index.html`, así se ve antes que nada, y la enciende
 * `compat.js`. Acá se la saca: apenas la app tiene algo para mostrar y las barras terminaron de sonar.
 */

/** Lo más que se espera a la primera pantalla, en milisegundos. Pasado eso, que se vea lo que haya. */
const PATIENCE = 4000;
/** Lo más que dura cada movimiento. Con la ventana tapada no avisan que terminaron. */
const LONGEST = 1000;

/** Cada pedazo de la entrada, y el del inicio al que va a parar. */
const PIECES = [
  [".splash-mark", "[data-logo]"],
  ["p", "[data-word]"],
] as const;

const wait = (time: number) => new Promise<void>((done) => setTimeout(done, time));

const still = (element: Element) =>
  Promise.race([
    Promise.allSettled(element.getAnimations({ subtree: true }).map(({ finished }) => finished)),
    wait(LONGEST),
  ]);

/** La primera pantalla se dibuja cuando se sabe qué hay guardado en el equipo. */
const filled = (root: Element) =>
  new Promise<void>((done) => {
    const look = () => {
      if (root.childElementCount === 0) return;
      watch.disconnect();
      done();
    };
    const watch = new MutationObserver(look);
    watch.observe(root, { childList: true });
    look();
  });

/** Dónde tiene que terminar para quedar justo arriba del otro. */
export const journey = (from: DOMRectReadOnly, to: DOMRectReadOnly) => ({
  right: to.left - from.left,
  down: to.top - from.top,
  size: to.width / from.width,
});

export async function endSplash(): Promise<void> {
  const page = document.documentElement;
  const splash = document.getElementById("splash");
  const root = document.getElementById("root");
  if (!splash || !root) return;
  if (page.dataset.opening === "yes") {
    await Promise.race([filled(root), wait(PATIENCE)]);
    await still(splash);
    // Se miden las dos antes de tocar nada: medir después de cambiar algo obliga a acomodar todo de nuevo.
    const trips = PIECES.flatMap(([here, there]) => {
      const [piece, place] = [splash.querySelector<HTMLElement>(here), root.querySelector(there)];
      if (!piece || !place) return [];
      const trip = journey(piece.getBoundingClientRect(), place.getBoundingClientRect());
      return [{ piece, trip }];
    });
    for (const { piece, trip } of trips) {
      piece.dataset.goes = "";
      piece.style.setProperty("--right", `${trip.right}px`);
      piece.style.setProperty("--down", `${trip.down}px`);
      piece.style.setProperty("--size", `${trip.size}`);
    }
    page.dataset.opening = "leaving";
    await still(splash);
    page.dataset.opening = "done";
  }
  splash.remove();
}
