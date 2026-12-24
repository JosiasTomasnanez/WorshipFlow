import { useEffect, useMemo, useState } from "react";
import { NoSetlist } from "../setlist/setlist-screen";
import { type Arrangement, arranged } from "../song/arrangement";
import { isMoment } from "../song/moment";
import type { Recording } from "../song/recording";
import { headline, type Setlist } from "../song/setlist";
import { keepPlace, placeIn } from "../song/setlists";
import { useSetlist, useSongs } from "../song/use-saved";
import { Page, Title } from "../ui/page";
import { Segments } from "../ui/segments";
import { slotsOf } from "./acts";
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
  const [slots] = useState(() => slotsOf(setlist.entries, songs));
  const playables = slots.map(({ playable }) => playable);
  if (!playables.some(Boolean)) return <Nothing setlist={setlist} />;
  return <Playing setlist={setlist} playables={playables} />;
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

interface PlayingProps extends Pick<ReadyProps, "setlist"> {
  playables: readonly (Playable | null)[];
}

function Playing({ setlist, playables: loaded }: PlayingProps) {
  const { id, entries } = setlist;
  /** Las que se armaron de otra manera acá mismo. */
  const [changed, setChanged] = useState<ReadonlyMap<string, Arrangement>>(new Map());
  const playables = useMemo(
    () =>
      loaded.map(
        (one): Playable | null => one && { ...one, saved: changed.get(one.song.id) ?? one.saved },
      ),
    [loaded, changed],
  );
  const acts = useMemo(
    () =>
      entries.map(({ pass }, at): Act | null => {
        const one = playables[at];
        return one ? { song: arranged(one.song, one.saved), load: one.load, pass } : null;
      }),
    [entries, playables],
  );
  const [program] = useState(() => {
    const fresh = new Program();
    const left = placeIn(setlist, Date.now());
    const first = acts.findIndex((act, at) => act && at >= left);
    fresh.setList(acts, first < 0 ? acts.findIndex(Boolean) : first);
    return fresh;
  });
  useEffect(() => program.setList(acts), [program, acts]);
  const desk = useDesk(program, true);
  const { at, turns } = program;
  useEffect(() => keepPlace(setlist, at, Date.now()), [setlist, at]);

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
        program={program}
        desk={desk}
        lineup={lineup}
        onArranged={(arrangement) =>
          setChanged((now) => new Map([...now, [playable.song.id, arrangement]]))
        }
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
          onEdit={() => desk.leave(`#repertorio/${id}`)}
          onClose={() => desk.setTab(null)}
        />
      )}
    </>
  );
}
