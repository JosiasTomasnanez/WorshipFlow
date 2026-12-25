import {
  ArrowDown,
  ArrowUp,
  Headphones,
  ListOrdered,
  Music2,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { SMALL } from "../adjust/card";
import { calledIn } from "../song/arrangements";
import { type Notation, spell } from "../song/chords";
import { HYMN } from "../song/demo";
import { rehearsalOf } from "../song/rehearsal";
import type { Entry } from "../song/setlist";
import { Button } from "../ui/button";
import { Sheet } from "../ui/sheet";
import { minutes } from "../ui/time";
import type { AboutEntry } from "./about";
import { MomentFields } from "./moment-fields";
import { TextBox } from "./text-box";

interface EntrySheetProps {
  entry: Entry;
  about: AboutEntry | undefined;
  notation: Notation;
  /** De qué repertorio es. */
  setlist: string;
  /** En qué lugar está, y cuántas hay. */
  place: number;
  count: number;
  onChange: (entry: Entry) => void;
  /** Elegir en qué tono y a qué tempo va. */
  onManner: () => void;
  /** Y en qué orden. */
  onOrder: () => void;
  onMove: (to: number) => void;
  onRemove: () => void;
  onClose: () => void;
}

const LINK = `key inline-flex items-center justify-center gap-3 font-semibold tracking-tight ${SMALL}`;

/** Lo que se puede cambiar de un renglón del repertorio. */
export function EntrySheet(props: EntrySheetProps) {
  const { entry, about, notation, setlist, place, count } = props;
  const { onChange, onManner, onOrder, onMove, onRemove, onClose } = props;
  const moment = "moment" in entry;
  const key = about && spell(about.key, notation);
  const order = about?.form.id && calledIn(about.form, setlist);
  const detail = about
    ? [key, about.tempo, minutes(about.seconds), order].filter(Boolean).join(" · ")
    : "No está en este equipo: puede que la hayan borrado.";
  return (
    <Sheet title={about?.title ?? entry.title} {...(!moment && { detail })} onClose={onClose}>
      {(close) => (
        <div className="space-y-5">
          {moment && (
            <>
              <MomentFields
                value={entry.moment}
                notation={notation}
                onChange={(moment) => onChange({ ...entry, moment })}
              />
              <TextBox
                label="Cómo se llama"
                value={entry.title}
                placeholder="Por ejemplo, Oración"
                longest={60}
                onChange={(title) => onChange({ ...entry, title })}
              />
            </>
          )}
          <TextBox
            label="Para acordarse"
            value={entry.note}
            placeholder="Por ejemplo, empieza la voz sola"
            longest={120}
            onChange={(note) => onChange({ ...entry, note })}
          />
          <div className="grid grid-cols-2 gap-2">
            <Button
              icon={ArrowUp}
              className={SMALL}
              disabled={place === 0}
              onClick={() => onMove(place - 1)}
            >
              Subir
            </Button>
            <Button
              icon={ArrowDown}
              className={SMALL}
              disabled={place === count - 1}
              onClick={() => onMove(place + 1)}
            >
              Bajar
            </Button>
            {about && !moment && (
              <>
                <Button icon={Music2} className={SMALL} aria-haspopup="dialog" onClick={onManner}>
                  Tono y tempo
                </Button>
                <Button icon={ListOrdered} className={SMALL} onClick={onOrder}>
                  Orden
                </Button>
              </>
            )}
            {about && !moment && (
              <a
                href={rehearsalOf(entry.song, setlist)}
                className={`${LINK} ${entry.song === HYMN ? "col-span-2" : ""}`}
              >
                <Headphones aria-hidden className="size-5" />
                Ensayar
              </a>
            )}
            {about && !moment && entry.song !== HYMN && (
              <a href={`#ajustar/${entry.song}/repertorio/${setlist}`} className={LINK}>
                <SlidersHorizontal aria-hidden className="size-5" />
                Ajustar
              </a>
            )}
          </div>
          <button
            type="button"
            data-tone="no"
            onClick={() => {
              close();
              onRemove();
            }}
            className="flex min-h-11 w-full items-center justify-center gap-2.5 font-semibold text-bright"
          >
            <Trash2 aria-hidden className="size-5" />
            Sacar del repertorio
          </button>
        </div>
      )}
    </Sheet>
  );
}
