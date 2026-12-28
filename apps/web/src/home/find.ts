/** Encontrar una canción entre muchas: escribiendo, o acomodando la lista. */
import type { About } from "../setlist/about";
import { spell } from "../song/chords";
import { isMinor, tonic } from "../song/key";
import { recall, remember } from "../ui/memory";

/** Con más de estas, buscarla es más rápido que deslizar la lista. */
export const MANY = 8;

export type Sort = "name" | "key" | "tempo" | "last";

export const SORTS: readonly { value: Sort; name: string }[] = [
  { value: "name", name: "Nombre" },
  { value: "key", name: "Tono" },
  { value: "tempo", name: "Tempo" },
  { value: "last", name: "Última vez" },
];

const KEY = "lista";
export const savedSort = (): Sort =>
  SORTS.find(({ value }) => value === recall(KEY))?.value ?? "name";
export const saveSort = (sort: Sort) => remember(KEY, sort);

/** Sin acentos ni mayúsculas: apurado, nadie los pone. */
const simple = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

type Searched = Pick<About, "title" | "credits" | "key" | "tempo" | "themes">;

/** Si una canción tiene todo lo que escribieron: en el nombre, en de quién es, en los temas, o en el tono y el tempo. */
export function finds(text: string) {
  const words = simple(text).split(/\s+/).filter(Boolean);
  return ({ title, credits, key, tempo, themes }: Searched) => {
    const where = simple([title, credits, ...themes].join(" "));
    // Estos, enteros: con un «7» no tienen que salir todas las que van a setenta y pico.
    const whole = [key, spell(key, "latin"), `${tempo}`].map(simple);
    return words.every((word) => where.includes(word) || whole.includes(word));
  };
}

/** De Do a Si, con el menor al lado de su mayor. Las que no tienen tono, al final. */
const keyPlace = (key: string) => (tonic(key) ?? 12) * 2 + (isMinor(key) ? 1 : 0);

type Listed = readonly [id: string, song: About];

/** Vienen por nombre, y las que empatan quedan así. `last` es el día en que fue cada una por última vez. */
export function sorted(
  songs: readonly Listed[],
  sort: Sort,
  last: ReadonlyMap<string, string>,
): readonly Listed[] {
  if (sort === "name") return songs;
  const place = ([id, { key, tempo }]: Listed) => {
    if (sort === "key") return keyPlace(key);
    if (sort === "tempo") return tempo;
    // El día, como un solo número. Las que nunca fueron, primero.
    return Number((last.get(id) ?? "").replaceAll("-", ""));
  };
  return [...songs].sort((one, other) => place(one) - place(other));
}
