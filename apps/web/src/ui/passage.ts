/**
 * El paso de una pantalla a otra: un fundido corto, y el disco que se tocó va hasta su lugar en la que se abre.
 * Lo dibuja el navegador con una foto de cada una, así que no traba nada. El que no sabe hacerlo, o el que
 * pidió menos movimiento, cambia de una vez como siempre.
 */
import { flushSync } from "react-dom";
import { goesBack, type Place } from "./place";

/** Lo que se espera a que la pantalla nueva tenga algo para mostrar. Mientras, se sigue viendo la otra. */
const PATIENCE = 200;

const NAME = "record";

/** El disco de lo que se abre o de lo que se deja, si está a la vista. */
function recordOf(root: HTMLElement, { screen, id }: Place): HTMLElement | undefined {
  const name = id || screen;
  return [...root.querySelectorAll<HTMLElement>("[data-record]")].find((one) => {
    // La pantalla que se abre no tiene más que uno, y no dice de qué es.
    if (one.dataset.record && one.dataset.record !== name) return false;
    const { top, bottom, width } = one.getBoundingClientRect();
    return width > 0 && bottom > 0 && top < innerHeight;
  });
}

const filled = (root: HTMLElement) =>
  new Promise<void>((done) => {
    if (root.childElementCount > 0) return done();
    const end = () => {
      watch.disconnect();
      done();
    };
    const watch = new MutationObserver(() => root.childElementCount > 0 && end());
    watch.observe(root, { childList: true });
    setTimeout(end, PATIENCE);
  });

/**
 * Chrome 111 a 113 ya lo traían, pero cada tanto se quedaban en el medio y la app no respondía más. Desde el 114 anda
 * bien, y se lo reconoce por otra cosa que apareció ahí. Los demás navegadores tuvieron esa antes que el pasaje.
 */
const able = "startViewTransition" in document && "popover" in HTMLElement.prototype;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
/** Si las fotos tardan más que esto, en milisegundos, el equipo no está para adornos: de ahí en más, de una vez. */
const TOO_LONG = 600;
let slow = false;

export function passage(before: Place, after: Place, change: () => void) {
  const root = document.getElementById("root");
  if (!root || !able || calm.matches || slow) return change();
  const back = goesBack(before, after);
  // Yendo, el disco es el de lo que se abre. Volviendo, el de lo que se deja.
  const which = back ? before : after;
  const old = recordOf(root, which);
  if (old) old.style.viewTransitionName = NAME;
  document.documentElement.dataset.passage = back ? "back" : "in";
  let fresh: HTMLElement | undefined;
  const asked = performance.now();
  const { ready, finished } = document.startViewTransition(async () => {
    flushSync(change);
    if (old) old.style.viewTransitionName = "";
    await filled(root);
    fresh = old && recordOf(root, which);
    if (fresh) fresh.style.viewTransitionName = NAME;
  });
  // Si se corta, por ejemplo porque se tocó otra cosa, ya se está en la pantalla nueva.
  ready.then(
    () => {
      slow = performance.now() - asked > TOO_LONG;
    },
    () => {},
  );
  finished
    .catch(() => {})
    .then(() => {
      if (fresh) fresh.style.viewTransitionName = "";
    });
}
