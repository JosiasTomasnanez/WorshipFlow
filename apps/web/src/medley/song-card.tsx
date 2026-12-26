import { SlidersHorizontal, X } from "lucide-react";
import { useState } from "react";
import { Card, SMALL } from "../adjust/card";
import { type Notation, spell } from "../song/chords";
import { described, isRecorded } from "../song/manner";
import { factsOf } from "../song/medley";
import { spanOf } from "../song/recording";
import { toneOf } from "../song/tone";
import { Button } from "../ui/button";
import { MannerSheet } from "../ui/manner-sheet";
import { bars } from "../ui/time";
import type { Change } from "../ui/use-draft";
import {
  type Draft,
  isFull,
  type Known,
  placesOf,
  soundsIn,
  withManner,
  withoutSong,
  withPart,
} from "./draft";

interface SongCardProps {
  draft: Draft;
  /** Cuál de las canciones es. */
  which: number;
  change: Change<Draft>;
  known: Known;
  notation: Notation;
}

/** Una de las canciones: cómo va en el medley, y sus partes para ir tocándolas en orden. */
export function SongCard({ draft, which, change, known, notation }: SongCardProps) {
  const [choosing, setChoosing] = useState(false);
  const song = draft.songs[which];
  if (!song) return null;
  const recording = known.get(song.id);
  const remove = (
    <button
      type="button"
      aria-label={`Quitar ${song.title}`}
      onClick={() => change((now) => withoutSong(now, which))}
      className="-m-2 grid size-11 shrink-0 place-items-center rounded-xl text-soft hover:text-ink"
    >
      <X aria-hidden className="size-5.5" />
    </button>
  );
  if (!recording) {
    return (
      <Card title={song.title} alert="No está en este equipo." aside={remove}>
        {null}
      </Card>
    );
  }
  const { manner } = song;
  const { key, tempo } = soundsIn(recording, manner);
  const places = placesOf(draft, which, recording);
  return (
    <Card title={recording.title} aside={remove}>
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 leading-snug">
          <span className="font-mono text-lg font-semibold">
            {[spell(key, notation), tempo].filter(Boolean).join(" · ")}
          </span>
          <span className="block text-sm text-soft">
            {isRecorded(manner) ? "Como se grabó" : described(manner, true)}
          </span>
        </p>
        <Button
          icon={SlidersHorizontal}
          className={`${SMALL} shrink-0`}
          aria-haspopup="dialog"
          aria-label={`Tono y tempo de ${recording.title}`}
          onClick={() => setChoosing(true)}
        >
          Tono y tempo
        </Button>
      </div>
      <fieldset
        aria-label={`Partes de ${recording.title}`}
        className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3"
      >
        {recording.parts.map((one, part) => {
          const { name, bar } = one;
          const [from, to] = spanOf(recording, part);
          const own = places[part] ?? [];
          return (
            <button
              key={bar}
              type="button"
              data-tone={toneOf(one)}
              disabled={isFull(draft)}
              onClick={() => change((now) => withPart(now, which, part, known))}
              className="clip flex min-h-15 flex-col justify-center rounded-xl px-3 py-2 text-left transition active:scale-[0.98]"
            >
              <span className="leading-tight font-semibold tracking-tight wrap-anywhere">
                {name}
              </span>
              <span className="mt-0.5 flex w-full items-center justify-between gap-2 text-sm">
                <span className="shrink-0 opacity-75">{bars(to - from)}</span>
                {/* En qué lugar va: el mismo número está en la lista del orden. */}
                {own.length > 0 && (
                  <span className="min-w-0 truncate rounded-md bg-black/40 px-1.5 font-mono font-semibold text-ink">
                    <span className="sr-only">{own.length > 1 ? "Va en " : "Va en el "}</span>
                    {own.join(" ")}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </fieldset>
      {choosing && (
        <MannerSheet
          detail={`Cómo va «${recording.title}» en este medley. En su canción no cambia nada.`}
          recorded={factsOf(recording)}
          value={manner}
          {...(recording.manner && { usual: recording.manner })}
          notation={notation}
          onDone={(next) => change((now) => withManner(now, which, next, known))}
          onClose={() => setChoosing(false)}
        />
      )}
    </Card>
  );
}
