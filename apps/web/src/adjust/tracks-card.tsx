import { ChevronDown, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { GROUPS } from "../live/mix";
import {
  inTheBand,
  type LeftOut,
  type Outlines,
  POINTS,
  type Recording,
  retracked,
  type Track,
  unpack,
} from "../song/recording";
import { Button } from "../ui/button";
import { Sheet } from "../ui/sheet";
import { Switch } from "../ui/switch";
import { Card, Hint, SMALL } from "./card";
import { Field } from "./field";
import { Hear } from "./hear";
import type { Listen } from "./use-listen";
import type { Edit } from "./use-recording";

const FAMILIES: Record<string, string> = { ...GROUPS, click: "Click" };
const LONGEST = 40;

const familyOf = ({ kind }: Track) => FAMILIES[kind] ?? (GROUPS.other as string);

/** Desde dónde escuchar una pista sola: donde ya suena con ganas. Muchas arrancan calladas un minuto. */
function entrance(outline: Uint8Array | undefined): number {
  if (!outline) return 0;
  const loudest = unpack(outline.reduce((max, one) => Math.max(max, one), 1));
  const from = outline.findIndex((byte) => unpack(byte) > loudest / 4);
  return Math.max(0, from / POINTS - 0.5);
}

interface TracksCardProps {
  recording: Recording;
  outlines: Outlines | null;
  edit: Edit;
  listen: Listen;
}

/** Las pistas: qué instrumento es cada una, y si se la usa. */
export function TracksCard({ recording, outlines, edit, listen }: TracksCardProps) {
  const { tracks, left } = recording;
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const names = (list: readonly { name: string }[]) => list.map(({ name }) => name).join(", ");
  const without = (reason: LeftOut["reason"]) => names(left.filter((one) => one.reason === reason));
  const holed = names(tracks.filter((track) => track.damaged));
  const ruined = without("unreadable");
  const strange = without("unsupported");
  const silent = without("silent");
  const trouble = [
    holed && `Con un pedazo roto, que suena en silencio: ${holed}.`,
    ruined && `Llegó rota y no quedó: ${ruined}.`,
    (holed || ruined) && "Si la canción está en otro lado, cargala de nuevo desde ahí.",
    strange && `De un tipo que no se puede leer: ${strange}.`,
  ].filter(Boolean);
  const count = tracks.length === 1 ? "1 pista" : `${tracks.length} pistas`;
  const track = tracks.find(({ id }) => id === chosen);
  return (
    <Card
      title="Pistas"
      alert={trouble.join(" ") || undefined}
      aside={<span className="text-soft">{count}</span>}
    >
      <Button
        className={`${SMALL} w-full`}
        aria-expanded={open}
        icon={ChevronDown}
        onClick={() => setOpen(!open)}
      >
        {open ? "Ocultarlas" : "Ver qué es cada una"}
      </Button>
      {open && (
        <ul className="grid gap-x-6 sm:grid-cols-2">
          {tracks.map((one) => (
            <li key={one.id} className="border-b border-line">
              <button
                type="button"
                aria-haspopup="dialog"
                onClick={() => setChosen(one.id)}
                className="flex min-h-12 w-full items-center gap-3 text-left"
              >
                <span
                  className={`min-w-0 flex-1 truncate ${one.on ? "" : "text-soft line-through"}`}
                >
                  {one.name}
                </span>
                {one.damaged && (
                  <TriangleAlert
                    role="img"
                    aria-label="Dañada"
                    data-tone="careful"
                    className="size-4.5 shrink-0 text-bright"
                  />
                )}
                <span className="shrink-0 text-sm text-soft">{familyOf(one)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {open && silent && (
        <Hint>
          {recording.split
            ? `La canción no tiene: ${silent}.`
            : `Venían vacías y no se guardaron: ${silent}.`}
        </Hint>
      )}
      {track && (
        <TrackSheet
          track={track}
          aside={track.kind === "reference" && tracks.some(inTheBand)}
          ready={outlines !== null}
          listen={listen}
          from={entrance(outlines?.[tracks.indexOf(track)])}
          onName={(name) =>
            edit((now) => ({
              ...now,
              tracks: now.tracks.map((one) => (one.id === track.id ? { ...one, name } : one)),
            }))
          }
          onChange={(changes) =>
            edit((now, outlines) =>
              retracked(
                now,
                now.tracks.map((one) => (one.id === track.id ? { ...one, ...changes } : one)),
                outlines,
              ),
            )
          }
          onClose={() => setChosen(null)}
        />
      )}
    </Card>
  );
}

interface TrackSheetProps {
  track: Track;
  /** Es la canción entera, y también están los instrumentos por separado. */
  aside: boolean;
  ready: boolean;
  listen: Listen;
  /** Desde qué segundo escucharla. */
  from: number;
  onName: (name: string) => void;
  onChange: (changes: Partial<Track>) => void;
  onClose: () => void;
}

function TrackSheet(props: TrackSheetProps) {
  const { track, aside, ready, listen, from, onName, onChange, onClose } = props;
  const { id, name, kind, on } = track;
  const click = kind === "click";
  return (
    <Sheet title="Pista" onClose={onClose}>
      {(close) => (
        <div className="space-y-6">
          <div className="flex items-center gap-2">
            <Hear
              name={`pista ${id}`}
              label="Escucharla sola"
              listen={listen}
              onPlay={() => listen.alone(id, from, `pista ${id}`)}
            />
            <Field
              label="Nombre de la pista"
              value={name}
              longest={LONGEST}
              onDone={(text) => text && onName(text)}
              className="h-11 flex-1 rounded-xl bg-deep px-4 text-lg font-medium inset-ring inset-ring-line"
            />
          </div>
          {listen.problem && <p className="text-soft">{listen.problem}</p>}
          <fieldset disabled={!ready} className="space-y-3">
            <legend className="font-semibold">Qué es</legend>
            <div className="grid grid-cols-3 gap-2">
              {Object.entries(FAMILIES).map(([family, title]) => (
                <button
                  key={family}
                  type="button"
                  aria-pressed={family === kind}
                  onClick={() => onChange({ kind: family, on: family !== "click" })}
                  className="key min-h-12 rounded-xl px-1.5 leading-tight font-semibold tracking-tight aria-pressed:key-lit max-[380px]:text-sm"
                >
                  {title}
                </button>
              ))}
            </div>
          </fieldset>
          {click ? (
            <Hint>
              No suena al tocar: el click lo hace la app, así sigue marcando aunque salten.
            </Hint>
          ) : (
            <div className="space-y-2">
              <Switch
                label={aside ? "Tenerla a mano al tocar" : "Suena al tocar"}
                on={on}
                disabled={!ready}
                onChange={(on) => onChange({ on })}
              />
              {aside && (
                <Hint>
                  No se suma a la banda. Para sacarse una duda, la oyen sola con «Oír», en la
                  mezcla.
                </Hint>
              )}
            </div>
          )}
          <Button main onClick={close} className="w-full">
            Listo
          </Button>
        </div>
      )}
    </Sheet>
  );
}
