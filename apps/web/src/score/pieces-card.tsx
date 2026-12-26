import { ChevronRight, GripVertical, Plus } from "lucide-react";
import { useState } from "react";
import { Card, Hint, SMALL } from "../adjust/card";
import { Paper, SHEET_EXAMPLE } from "../adjust/paper";
import { PartName } from "../live/part-name";
import { type Notation, plain } from "../song/chords";
import { inBars, isSung } from "../song/lyrics";
import {
  type LaidPiece,
  laidOut,
  MOST_TURNS,
  playersAt,
  type Strength,
  strengthsOf,
} from "../song/score";
import { colorsIn, type Tone, toneOf } from "../song/tone";
import { Button } from "../ui/button";
import { Sheet } from "../ui/sheet";
import { bars as countBars } from "../ui/time";
import type { Change } from "../ui/use-draft";
import { useReorder } from "../ui/use-reorder";
import { appended, begun, type Draft, invented, moved } from "./draft";
import { FORCES, Force } from "./force";
import { PieceSheet } from "./piece-sheet";

interface PiecesCardProps {
  draft: Draft;
  change: Change<Draft>;
  notation: Notation;
}

/** Cómo empieza una parte: su primer renglón, o los acordes si nadie canta. */
function opening({ rows }: LaidPiece, notation: Notation): string {
  const sung = rows.find(({ text }) => isSung(text));
  return sung
    ? plain(sung.text).trim()
    : inBars(rows.flatMap(({ bars }) => bars).slice(0, 4), notation);
}

type Open =
  | { panel: "add" | "name" | "paste" }
  /** Una de las veces que se toca una parte. */
  | { panel: "piece"; at: number }
  | null;

/** Las partes en el orden en que se tocan. */
export function PiecesCard({ draft, change, notation }: PiecesCardProps) {
  const { score } = draft;
  const { order, pieces } = score;
  const [open, setOpen] = useState<Open>(null);
  const reorder = useReorder((from, to) => change((now) => moved(now, from, to)));
  const laid = laidOut(score);
  const strengths = strengthsOf(score);
  const close = () => setOpen(null);
  const full = order.length >= MOST_TURNS;
  /** Lo que le falta para que se oiga algo. */
  const lack = (piece: LaidPiece, force: Strength) => {
    if (piece.bars === 0) return "Vacía";
    if (piece.silent) return "Faltan los acordes";
    return score.band.length > 0 && playersAt(score, force).length === 0 ? "No toca nadie" : "";
  };
  return (
    <Card
      title="Partes"
      aside={
        order.length > 0 && (
          <Button
            className={SMALL}
            aria-haspopup="dialog"
            onClick={() => setOpen({ panel: "paste" })}
          >
            Pegar otra letra
          </Button>
        )
      }
    >
      {order.length === 0 ? (
        <Hint>Van en el orden en que se tocan. Cada una lleva su letra y sus acordes.</Hint>
      ) : (
        <ol ref={reorder.list} aria-label="Orden de la canción" className="mb-2!">
          {order.map(({ piece }, index) => {
            const own = laid[piece];
            const force = strengths[index];
            if (!own || !force) return null;
            return (
              <PieceRow
                // biome-ignore lint/suspicious/noArrayIndexKey: la misma parte puede ir varias veces.
                key={index}
                name={own.name}
                tone={toneOf({ name: own.name, color: pieces[piece]?.color })}
                opening={opening(own, notation) || "Sin letra"}
                bars={own.bars}
                force={force}
                lack={lack(own, force)}
                place={reorder.row(index)}
                handle={reorder.handle(index)}
                onOpen={() => setOpen({ panel: "piece", at: index })}
              />
            );
          })}
        </ol>
      )}
      <Button
        icon={Plus}
        disabled={full}
        aria-haspopup="dialog"
        onClick={() => setOpen({ panel: pieces.length > 0 ? "add" : "name" })}
        className={`${SMALL} w-full`}
      >
        Agregar una parte
      </Button>

      {open?.panel === "piece" && order[open.at] && (
        <PieceSheet
          draft={draft}
          at={open.at}
          change={change}
          notation={notation}
          full={full}
          onClose={close}
        />
      )}
      {open?.panel === "add" && (
        <Sheet
          title="Agregar una parte"
          detail="Queda antes del final. Después la podés arrastrar a donde va."
          onClose={() => setOpen((now) => (now?.panel === "add" ? null : now))}
        >
          {(close) => (
            <div className="space-y-4">
              <fieldset aria-label="Las que ya están" className="grid grid-cols-2 gap-2">
                {pieces.map(({ name, color }, piece) => (
                  <button
                    // biome-ignore lint/suspicious/noArrayIndexKey: dos partes pueden llamarse igual.
                    key={piece}
                    type="button"
                    data-tone={toneOf({ name, color })}
                    onClick={() => {
                      change((now) => appended(now, piece)[0]);
                      close();
                    }}
                    className="clip min-h-13 rounded-xl px-3 leading-tight font-semibold tracking-tight wrap-anywhere"
                  >
                    {name}
                  </button>
                ))}
              </fieldset>
              <Button icon={Plus} onClick={() => setOpen({ panel: "name" })} className="w-full">
                Otra nueva
              </Button>
            </div>
          )}
        </Sheet>
      )}
      {open?.panel === "name" && (
        <PartName
          name=""
          colors={colorsIn(pieces)}
          onName={(name, color) => {
            const [, at] = invented(draft, name, color);
            change((now) => invented(now, name, color)[0]);
            setOpen({ panel: "piece", at });
          }}
          onClose={() => setOpen((now) => (now?.panel === "name" ? null : now))}
        />
      )}
      {open?.panel === "paste" && (
        <PasteSheet onUse={(text) => change((now) => begun(text, now))} onClose={close} />
      )}
    </Card>
  );
}

interface PieceRowProps {
  name: string;
  tone: Tone;
  opening: string;
  bars: number;
  force: Strength;
  /** Por qué no se va a oír nada, si es así. */
  lack: string;
  place: ReturnType<ReturnType<typeof useReorder>["row"]>;
  handle: ReturnType<ReturnType<typeof useReorder>["handle"]>;
  onOpen: () => void;
}

function PieceRow(props: PieceRowProps) {
  const { name, tone, opening, bars, force, lack, place, handle, onOpen } = props;
  return (
    <li {...place} className="group relative pb-2 data-held:z-10">
      <div
        data-tone={tone}
        className="clip flex rounded-xl group-data-held:shadow-2xl group-data-held:shadow-black"
      >
        <button
          type="button"
          {...handle}
          aria-label={`Mover ${name}`}
          title="Arrastrala, o usá las flechas del teclado"
          className="grid w-11 shrink-0 cursor-grab touch-none place-items-center rounded-l-xl opacity-60 group-data-held:cursor-grabbing group-data-held:opacity-100"
        >
          <GripVertical aria-hidden className="size-5" />
        </button>
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={onOpen}
          className="flex min-h-15 min-w-0 flex-1 items-center gap-3 rounded-r-xl py-2 pr-2.5 text-left outline-offset-[-3px]"
        >
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 leading-tight font-semibold tracking-tight wrap-anywhere">
                {name}
              </span>
              {lack ? (
                <span data-tone="careful" className="shrink-0 text-sm text-bright">
                  {lack}
                </span>
              ) : (
                <span className="shrink-0 text-sm opacity-75">{countBars(bars)}</span>
              )}
            </span>
            <span className="mt-0.5 block truncate text-sm text-soft">{opening}</span>
          </span>
          <Force value={force} />
          <span className="sr-only">{FORCES[force]}</span>
          <ChevronRight aria-hidden className="size-4.5 shrink-0 opacity-60" />
        </button>
      </div>
    </li>
  );
}

function PasteSheet({ onUse, onClose }: { onUse: (text: string) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  return (
    <Sheet
      title="Pegar otra letra"
      detail="Reemplaza todas las partes. El nombre, el tempo y la banda quedan como están."
      onClose={onClose}
    >
      {(close) => (
        <div className="space-y-3">
          <Paper
            label="Letra y acordes"
            value={text}
            rows={12}
            placeholder={SHEET_EXAMPLE}
            onChange={setText}
          />
          <Button
            main
            disabled={!text.trim()}
            onClick={() => {
              onUse(text);
              close();
            }}
            className="w-full"
          >
            Usar esta
          </Button>
        </div>
      )}
    </Sheet>
  );
}
