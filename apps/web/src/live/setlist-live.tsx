import { useCallback, useEffect, useMemo, useState } from "react";
import { everySong } from "../setlist/about";
import { PickSheet } from "../setlist/pick-sheet";
import { NoSetlist } from "../setlist/setlist-screen";
import { type Arrangement, arranged } from "../song/arrangement";
import { type Manner, sameManner } from "../song/manner";
import { isMoment } from "../song/moment";
import type { Recording } from "../song/recording";
import { type Entry, headline, MOST, planned, type Setlist } from "../song/setlist";
import { keepPlace, placeIn, setlists } from "../song/setlists";
import { useSetlist, useSongs } from "../song/use-saved";
import { useHeldWorkshop } from "../song/workshop";
import { Page, Title } from "../ui/page";
import { Segments } from "../ui/segments";
import { type FindPlayables, playablesIn, usualManner } from "./acts";
import { comingIn, type Lineup, type Row } from "./lineup";
import { ListSheet } from "./list-sheet";
import { LiveSong } from "./live-song";
import type { Playable } from "./playable";
import { type Act, Program } from "./program";
import { type Tab, useDesk } from "./use-desk";

/** Un repertorio, para tocarlo de corrido. */
export function SetlistLive({ id }: { id: string }) {
  const songs = useSongs();
  const setlist = useSetlist(id);
  if (!songs || setlist === undefined) return null;
  return setlist ? <Ready setlist={setlist} songs={songs} /> : <NoSetlist />;
}

interface ReadyProps {
  setlist: Setlist;
  songs: readonly Recording[];
}

function Ready({ setlist, songs }: ReadyProps) {
  const [find] = useState(() => playablesIn(songs));
  if (!find(setlist.entries).some(Boolean)) return <Nothing setlist={setlist} />;
  return <Playing loaded={setlist} songs={songs} find={find} />;
}

/** No hay ninguna que se pueda tocar. */
const Nothing = ({ setlist: { id, entries } }: Pick<ReadyProps, "setlist">) => (
  <Page>
    <Title arrived>No hay nada para tocar</Title>
    <p className="max-w-prose text-lg text-soft">
      {entries.length === 0
        ? "Este repertorio todavía no tiene canciones."
        : "Las canciones de este repertorio no están en este equipo. Volvé a cargarlas, o cambialas por otras."}
    </p>
    <a
      href={`#repertorio/${id}`}
      className="key-lit inline-flex min-h-12 items-center self-start rounded-xl px-6 text-lg font-semibold tracking-tight"
    >
      Cambiar el repertorio
    </a>
  </Page>
);

const actsOf = (entries: readonly Entry[], playables: readonly (Playable | null)[]) =>
  entries.map(({ pass }, at): Act | null => {
    const one = playables[at];
    return one ? { song: arranged(one.song, one.saved), load: one.load, pass } : null;
  });

interface PlayingProps extends Pick<ReadyProps, "songs"> {
  loaded: Setlist;
  find: FindPlayables;
}

function Playing({ loaded, songs, find }: PlayingProps) {
  useHeldWorkshop();
  const [setlist, setSetlist] = useState(loaded);
  const { id, entries } = setlist;
  /** Las que se armaron de otra manera acá mismo. */
  const [changed, setChanged] = useState<ReadonlyMap<string, Arrangement>>(new Map());
  const playablesOf = useCallback(
    (entries: readonly Entry[]) =>
      find(entries).map(
        (one): Playable | null => one && { ...one, saved: changed.get(one.song.id) ?? one.saved },
      ),
    [find, changed],
  );
  const playables = useMemo(() => playablesOf(entries), [playablesOf, entries]);
  const acts = useMemo(() => actsOf(entries, playables), [entries, playables]);
  const [program] = useState(() => {
    const fresh = new Program();
    const left = placeIn(setlist, Date.now());
    const first = acts.findIndex((act, at) => act && at >= left);
    fresh.setList(acts, first < 0 ? acts.findIndex(Boolean) : first);
    return fresh;
  });
  useEffect(() => program.setList(acts), [program, acts]);
  const desk = useDesk(program, true);
  const { at, turns, done } = program;
  useEffect(() => keepPlace(setlist, done ? 0 : at, Date.now()), [setlist, at, done]);

  const [adding, setAdding] = useState(false);
  const every = useMemo(() => (adding ? everySong(songs) : null), [adding, songs]);
  /** Las que piden en el momento van a continuación, y quedan en el repertorio. */
  const add = (chosen: readonly string[]) => {
    program.settle();
    const place = program.at + 1;
    const fresh = chosen
      .slice(0, MOST - entries.length)
      .map((song) => planned(song, every?.get(song)?.title ?? ""));
    const next = { ...setlist, entries: entries.toSpliced(place, 0, ...fresh) };
    program.setList(actsOf(next.entries, playablesOf(next.entries)));
    // Con todo parado se pasa a ella, y ahí la lista ya no hace falta.
    if (!program.sounding) desk.setTab(null);
    program.pick(place);
    change(next);
  };
  const change = (next: Setlist) => {
    setSetlist(next);
    // Aunque no se pueda guardar, ahora se toca igual.
    setlists.put(next).catch(() => {});
  };

  const entry = entries[at];
  const usual = entry && "song" in entry ? usualManner(songs, entry.song) : undefined;
  /** Vale solo para esta vez: otro domingo puede cantar otra persona. */
  const choose = (manner: Manner) => {
    const kept = usual && sameManner(manner, usual) ? undefined : manner;
    change({
      ...setlist,
      entries: entries.map((one, index) => (index === at ? { ...one, manner: kept } : one)),
    });
  };

  const [now] = useState(() => new Date());
  const lineup = useMemo((): Lineup => {
    const rows = entries.map((entry, index): Row => {
      const { id, title, note, pass } = entry;
      const song = acts[index]?.song ?? null;
      const row = { id, title: song?.title ?? title, note, pass, song };
      return "moment" in entry ? { ...row, moment: entry.moment } : row;
    });
    return { id, ...headline(setlist, now), rows };
  }, [id, setlist, entries, acts, now]);

  const playable = playables[at] as Playable;
  const tabs = (
    <Segments<Tab>
      label="Qué se ve"
      options={[
        { value: "list", name: "Repertorio" },
        { value: "song", name: isMoment(playable.song) ? "Este momento" : "Esta canción" },
      ]}
      value={desk.tab ?? "list"}
      onChange={desk.setTab}
    />
  );
  return (
    <>
      <LiveSong
        key={turns}
        {...playable}
        adjust={playable.adjust && `${playable.adjust}/vivo/${id}`}
        program={program}
        desk={desk}
        lineup={lineup}
        onArranged={(arrangement) =>
          setChanged((now) => new Map([...now, [playable.song.id, arrangement]]))
        }
        usual={usual}
        onManner={usual && choose}
        tabs={tabs}
        home
      />
      {desk.tab === "list" && (
        <ListSheet
          lineup={lineup}
          program={program}
          coming={comingIn(lineup, program)}
          notation={desk.notation}
          tabs={tabs}
          onAdd={entries.length < MOST ? () => setAdding(true) : undefined}
          onEdit={() => desk.leave(`#repertorio/${id}`)}
          onClose={() => desk.setTab(null)}
        />
      )}
      {every && (
        <PickSheet
          title="Otra canción"
          detail="Queda justo después de esta."
          songs={every}
          used={new Set(entries.flatMap((entry) => ("song" in entry ? entry.song : [])))}
          notation={desk.notation}
          onPick={add}
          onClose={() => setAdding(false)}
        />
      )}
    </>
  );
}
