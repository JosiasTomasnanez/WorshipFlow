import { useDeferredValue, useMemo, useState } from "react";
import type { About } from "../setlist/about";
import { ago, lastTimes, type Setlist } from "../song/setlist";
import { SearchBox } from "../ui/search-box";
import { Segments } from "../ui/segments";
import { finds, MANY, SORTS, savedSort, saveSort, sorted } from "./find";

/** Las canciones que se buscan, en el orden en que se las quiere ver. */
export function useFinder(songs: ReadonlyMap<string, About>, setlists: readonly Setlist[]) {
  const many = songs.size > MANY;
  const [text, setText] = useState("");
  const [chosen, setChosen] = useState(savedSort);
  const [now] = useState(() => new Date());
  const sort = many ? chosen : "name";
  const wanted = useDeferredValue(text);
  const last = useMemo(() => lastTimes(setlists, now), [setlists, now]);
  const found = useMemo(() => {
    const matches = finds(wanted);
    return sorted(
      [...songs].filter(([, song]) => matches(song)),
      sort,
      last,
    );
  }, [songs, wanted, sort, last]);
  return {
    found,
    many,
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

type Finder = Pick<ReturnType<typeof useFinder>, "text" | "setText" | "sort" | "setSort">;

/** Lo que se usa para encontrarla. Con pocas no hace falta. */
export const FinderBar = ({ text, setText, sort, setSort }: Finder) => (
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
