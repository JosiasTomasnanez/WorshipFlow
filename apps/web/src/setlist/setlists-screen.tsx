import { Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { inOrder, isPast, type Setlist } from "../song/setlist";
import { useSetlists, useSongs } from "../song/use-saved";
import { Page, Title } from "../ui/page";
import { everySong } from "./about";
import { FirstSetlist, SetlistRow } from "./setlist-row";
import { NEW } from "./use-setlist-edit";

/** Todos los repertorios de este equipo: los que vienen, y los que ya pasaron para volver a usarlos. */
export function SetlistsScreen() {
  const songs = useSongs();
  const all = useSetlists();
  const [now] = useState(() => new Date());
  const every = useMemo(() => everySong(songs ?? []), [songs]);
  if (!songs || !all) return null;
  const sorted = inOrder(all, now);
  const group = (name: string, some: (setlist: Setlist) => boolean) => {
    const own = sorted.filter(some);
    return (
      own.length > 0 && (
        <section aria-label={name} className="space-y-3">
          <h2 className="text-[0.9375rem] text-soft">{name}</h2>
          <ul className="grid gap-2.5">
            {own.map((setlist) => (
              <SetlistRow key={setlist.id} setlist={setlist} songs={every} now={now} />
            ))}
          </ul>
        </section>
      )
    );
  };
  return (
    <Page
      action={
        <a
          href={NEW}
          aria-label="Repertorio nuevo"
          className="key-lit inline-flex min-h-12 items-center gap-2 rounded-xl pr-5 pl-4 text-lg font-semibold tracking-tight"
        >
          <Plus aria-hidden className="size-5" />
          Nuevo
        </a>
      }
    >
      <Title>Repertorios</Title>
      {sorted.length === 0 && <FirstSetlist />}
      {group("Los que vienen", (one) => one.date !== "" && !isPast(one, now))}
      {group("Sin fecha", (one) => one.date === "")}
      {group("Anteriores", (one) => isPast(one, now))}
    </Page>
  );
}
