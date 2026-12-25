/** De qué es cada canción, para encontrarla: Adoración, Navidad, Santa Cena. Los elige cada equipo. */

/** Los que casi todos usan. Con uno propio no hace falta ninguno de estos. */
export const USUAL_THEMES = [
  "Alabanza",
  "Adoración",
  "Oración",
  "Ofrenda",
  "Santa Cena",
  "Navidad",
  "Semana Santa",
] as const;

export const LONGEST_THEME = 24;
/** Con más, un tema ya no separa nada. */
export const MOST_THEMES = 12;

interface Themed {
  themes?: readonly string[] | undefined;
}

const order = new Intl.Collator("es", { sensitivity: "base" });
/** «navidad» y «Navidad» son lo mismo. */
const same = (one: string) => (other: string) => order.compare(one, other) === 0;

/** Todos los que hay, sin repetir y por orden alfabético. */
export function themesIn(songs: Iterable<Themed>): string[] {
  const found: string[] = [];
  for (const { themes = [] } of songs) {
    for (const theme of themes) if (!found.some(same(theme))) found.push(theme);
  }
  return found.sort(order.compare);
}

/** Lo que se ofrece al elegir: los de siempre, y después los que inventaron. */
export const offered = (songs: Iterable<Themed>): string[] => [
  ...USUAL_THEMES,
  ...themesIn(songs).filter((theme) => !USUAL_THEMES.some(same(theme))),
];

export const isAbout = ({ themes = [] }: Themed, theme: string) => themes.some(same(theme));

/** Le pone ese tema, o se lo saca si ya lo tenía. Sin ninguno no queda nada guardado. */
export function toggled(themes: readonly string[] = [], theme: string) {
  const without = themes.filter((one) => !same(theme)(one));
  const next = without.length < themes.length ? without : [...themes, theme].slice(0, MOST_THEMES);
  return next.length > 0 ? next : undefined;
}
