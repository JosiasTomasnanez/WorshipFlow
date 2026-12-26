import { useDeferredValue, useMemo, useState } from "react";
import type { About } from "../setlist/about";
import { ago, lastTimes, type Setlist } from "../song/setlist";
import { isAbout, themesIn } from "../song/themes";
import { Chip } from "../ui/chip";
import { SearchBox } from "../ui/search-box";
import { Segments } from "../ui/segments";
import { finds, MANY, SORTS, savedSort, saveSort, sorted } from "./find";

/** Las canciones que se buscan, en el orden en que se las quiere ver. */
export function useFinder(songs: ReadonlyMap<string, About>, setlists: readonly Setlist[]) {
  const many = songs.size > MANY;
  const [text, setText] = useState("");
  /** No queda elegido para la próxima vez: parecería que faltan canciones. */
  const [picked, setTheme] = useState<string | null>(null);
  const themes = useMemo(() => themesIn(songs.values()), [songs]);
  const theme = picked !== null && themes.includes(picked) ? picked : null;
  const [chosen, setChosen] = useState(savedSort);
  const [now] = useState(() => new Date());
  const sort = many ? chosen : "name";
  const wanted = useDeferredValue(text);
  const last = useMemo(() => lastTimes(setlists, now), [setlists, now]);
  const found = useMemo(() => {
    const matches = finds(wanted);
    return sorted(
      [...songs].filter(([, song]) => matches(song) && (theme === null || isAbout(song, theme))),
      sort,
      last,
    );
  }, [songs, wanted, sort, last, theme]);
  return {
    found,
    many,
    /** Hay algo con qué buscar. Con pocas y sin temas, no hace falta. */
    useful: many || themes.length > 0,
    themes,
    theme,
    setTheme,
    text,
    setText,
    sort,
    setSort(next: typeof sort) {
      setChosen(next);
      saveSort(next);
    },
    /** Hace cuánto fue. Si nunca, solo se lo dice cuando se está mirando eso. */
    lastTime(id: string) {
      const day = last.get(id);
      return day ? ago(day, now) : sort === "last" ? "Todavía no se tocó" : "";
    },
  };
}

type Finder = Omit<ReturnType<typeof useFinder>, "found" | "useful" | "lastTime">;

/** Lo que se usa para encontrarla. */
export const FinderBar = ({ many, ...finder }: Finder) => (
  <>
    {many && <Search {...finder} />}
    {finder.themes.length > 0 && <Themes {...finder} />}
  </>
);

const Search = ({ text, setText, sort, setSort }: Omit<Finder, "many">) => (
  <>
    <SearchBox value={text} onChange={setText} className="min-w-36 flex-1 sm:max-w-xs" />
    <Segments
      label="Ordenar por"
      options={SORTS}
      value={sort}
      onChange={setSort}
      // Cada uno ocupa según lo que dice: así entran todos en un renglón.
      className="w-full *:flex-auto *:px-2 *:whitespace-nowrap sm:w-88"
    />
  </>
);

/** Uno solo a la vez. Son los que inventaron ustedes: si no entran, se deslizan. */
const Themes = ({ themes, theme, setTheme }: Pick<Finder, "themes" | "theme" | "setTheme">) => (
  <fieldset
    aria-label="Tema"
    className="-mx-1 flex w-full min-w-0 gap-2 overflow-x-auto p-1 scrollbar-none"
  >
    <Chip on={theme === null} onClick={() => setTheme(null)}>
      Todas
    </Chip>
    {themes.map((one) => (
      <Chip key={one} on={one === theme} onClick={() => setTheme(one === theme ? null : one)}>
        {one}
      </Chip>
    ))}
  </fieldset>
);
