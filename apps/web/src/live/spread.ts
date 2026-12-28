/** Con una consola de muchos canales, por dónde sale cada cosa si nadie eligió otra. */
import type { Route } from "../audio/protocol";

/** Los dos canales que empiezan en `first`, o uno solo. */
export const pair = (first: number): Route => ({ left: first, right: first + 1 });
export const single = (channel: number): Route => ({ left: channel, right: channel });

/** El primero de los dos canales a los que pertenece. */
export const pairOf = ({ left }: Route) => left - (left % 2);

/** El canal del código de tiempo, si se usa: por ahí no puede salir nada más. */
export type Taken = number | null;

/** Se puede usar en un equipo con esa cantidad de canales. */
export const isRoute = ({ left, right }: Route, outputs: number, taken: Taken = null) =>
  [left, right].every(
    (one) => Number.isInteger(one) && one >= 0 && one < outputs && one !== taken,
  ) &&
  (left === right || (left % 2 === 0 && right === left + 1));

/** En qué orden quedan en la consola: el de la mezcla. */
const ORDER = [
  ...["drums", "bass", "guitar", "keys", "synth", "strings", "winds", "voices", "other", "pad"],
];
/** Qué se va separando del resto a medida que hay más canales. */
const SPLITS: readonly (readonly string[])[] = [
  ["drums", "bass"],
  ["voices"],
  ["bass"],
  ["guitar"],
  ["pad"],
  ["synth", "strings", "winds", "other"],
  ["strings", "winds"],
  ["other"],
  ["winds"],
];

/**
 * El click por el primero y la voz guía por el segundo, que son para los músicos. Los demás se reparten de a dos: con
 * cuatro canales va toda la banda junta, y con más se van separando las familias.
 */
export function spread(outputs: number, taken: Taken = null): (id: string) => Route {
  const every = choices(outputs, taken).filter(({ left }) => left > 1);
  const pairs = every.filter(({ left, right }) => left !== right);
  // Con cuatro canales y uno ocupado, para la banda queda uno solo.
  const free = pairs.length > 0 ? pairs : every;
  const groups = new Map(ORDER.map((id) => [id, 0]));
  SPLITS.slice(0, free.length - 1).forEach((ids, index) => {
    for (const id of ids) groups.set(id, index + 1);
  });
  const places = [...new Set(groups.values())];
  return (id) => {
    if (id === "click") return single(0);
    if (id === "guide") return single(1);
    // La canción entera en un solo archivo va con las teclas: están siempre en el grupo que queda.
    return free[places.indexOf(groups.get(id) ?? 0)] as Route;
  };
}

/** «3 y 4», o «3». En la consola se cuentan desde uno. */
export const routeName = ({ left, right }: Route) =>
  left === right ? `${left + 1}` : `${left + 1} y ${right + 1}`;

/** Todo lo que se puede elegir: cada par, y cada uno de los dos solo. */
export const choices = (outputs: number, taken: Taken = null): Route[] =>
  Array.from({ length: outputs / 2 }, (_, index) => index * 2)
    .flatMap((first) => [pair(first), single(first), single(first + 1)])
    .filter((one) => isRoute(one, outputs, taken));
