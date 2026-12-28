import { Cable, Play } from "lucide-react";
import { useState } from "react";
import { isSpread } from "../audio/outputs";
import { songCount } from "../setlist/about";
import { NoSetlist } from "../setlist/setlist-screen";
import type { Recording } from "../song/recording";
import { headline, type Setlist } from "../song/setlist";
import { useSetlist, useSongs } from "../song/use-saved";
import { BackLink } from "../ui/back-link";
import { Page, Title } from "../ui/page";
import { useWakeLock } from "../ui/use-wake-lock";
import { Finds, ICONS } from "./finds";
import { Sides } from "./sides";
import { useBefore } from "./use-before";

/** Lo último que se mira antes de tocar: que esté todo, y que salga por donde tiene que salir. */
export function BeforeScreen({ id }: { id: string }) {
  return id ? <OfSetlist id={id} /> : <OfAll />;
}

function OfSetlist({ id }: { id: string }) {
  const songs = useSongs();
  const setlist = useSetlist(id);
  if (!songs || setlist === undefined) return null;
  return setlist ? <Before songs={songs} setlist={setlist} /> : <NoSetlist />;
}

function OfAll() {
  const songs = useSongs();
  return songs && <Before songs={songs} setlist={null} />;
}

interface BeforeProps {
  songs: readonly Recording[];
  /** Sin uno, se miran todas las canciones del equipo. */
  setlist: Setlist | null;
}

function Before({ songs, setlist }: BeforeProps) {
  const [now] = useState(() => new Date());
  const verdict = useBefore(setlist?.entries ?? null, songs);
  useWakeLock(true);
  if (!verdict) return null;
  const { level, headline: title, findings } = verdict;
  const Icon = ICONS[level];
  const what = setlist
    ? `${headline(setlist, now).title} · ${songCount(setlist.entries)}`
    : songs.length === 1
      ? "La canción de este equipo"
      : `Las ${songs.length} canciones de este equipo`;
  return (
    <Page
      tone={level}
      back={setlist && <BackLink href={`#repertorio/${setlist.id}`}>Repertorio</BackLink>}
      action={
        setlist && (
          <a
            href={`#vivo/${setlist.id}`}
            data-tone="base"
            className="key-lit inline-flex min-h-12 items-center gap-2.5 rounded-xl px-6 text-lg font-semibold tracking-tight"
          >
            <Play aria-hidden className="size-5 fill-current" />
            Tocar
          </a>
        )
      }
    >
      <div className="-order-2">
        <Icon aria-hidden className="mb-4 size-14 text-bright flat:mb-2 flat:size-9" />
        <Title>{title}</Title>
        {(setlist || songs.length > 0) && <p className="mt-3 text-lg text-soft">{what}</p>}
      </div>
      <Finds findings={findings} />
      {isSpread() ? <ToOutputs /> : <Sides first={level === "ready"} />}
    </Page>
  );
}

/** Con cada cosa por su canal, los lados no dicen nada: se prueban uno por uno. */
const ToOutputs = () => (
  <a
    href="#salidas"
    className="key inline-flex min-h-14 items-center gap-3 self-start rounded-2xl px-6 text-lg font-semibold tracking-tight"
  >
    <Cable aria-hidden className="size-6 shrink-0" />
    Probar canal por canal
  </a>
);
