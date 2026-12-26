/** En qué pantalla se está, según la dirección, y para qué lado se va al pasar a otra. */

/** Lo que dice la dirección: `#ajustar/1a2b3c4d/repertorio/5e6f7a8b`. */
export interface Place {
  screen: string;
  id: string;
  from: string;
}

export function placeOf(hash: string): Place {
  const [screen = "", id = "", ...from] = hash.slice(1).split("/");
  return { screen, id, from: from.join("/") };
}

const HOME = ["", "inicio"];

/** Se vuelve si se va al inicio, o a la pantalla que la abrió. */
export function goesBack(before: Place, after: Place): boolean {
  if (HOME.includes(after.screen)) return true;
  if (HOME.includes(before.screen)) return false;
  return before.from !== "" && before.from === [after.screen, after.id].filter(Boolean).join("/");
}
