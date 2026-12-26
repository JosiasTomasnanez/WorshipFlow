import { GripVertical, X } from "lucide-react";
import { Card, Hint } from "../adjust/card";
import { Strip } from "../home/strip";
import { type Piece, partIn } from "../song/medley";
import { type Recording, spanOf, startOf, WAVE } from "../song/recording";
import { toneOf } from "../song/tone";
import { bars, minutes } from "../ui/time";
import type { Change } from "../ui/use-draft";
import { useReorder } from "../ui/use-reorder";
import { clashing, type Draft, type Known, withMoved, withoutPiece } from "./draft";

interface OrderCardProps {
  draft: Draft;
  change: Change<Draft>;
  known: Known;
}

/** Lo que se cuenta de una parte del medley. */
function told({ songs }: Draft, piece: Piece, known: Known) {
  const song = songs[piece.song];
  const recording = known.get(song?.id ?? "");
  if (!song || !recording) return null;
  const part = partIn(recording, piece);
  const [from, to] = spanOf(recording, part);
  const own = recording.parts[part] as Recording["parts"][number];
  return {
    ...{ name: own.name, tone: toneOf(own), title: recording.title, bars: to - from },
    wave: recording.wave.slice(from * WAVE, to * WAVE),
    seconds: (startOf(recording, to) - startOf(recording, from)) / song.manner.speed,
  };
}

/** Todas las partes, y cuánto dura. */
function whole(draft: Draft, known: Known) {
  const all = draft.pieces.map((piece) => told(draft, piece, known));
  const parts = all.flatMap((one) => one ?? []);
  return { all, parts, lasts: minutes(parts.reduce((sum, one) => sum + one.seconds, 0)) };
}

/** Mientras se tocan las partes, en un celu la lista queda más abajo: esto va creciendo a la vista. */
export function OrderBar({ draft, known }: Omit<OrderCardProps, "change">) {
  const { parts, lasts } = whole(draft, known);
  if (parts.length === 0) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none sticky bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-10 flex items-center gap-3 rounded-2xl bg-raised p-2 pr-3.5 shadow-lg shadow-black/60 inset-ring inset-ring-line lg:hidden"
    >
      <Strip parts={parts} className="h-9 min-w-0 flex-1" />
      <span className="font-mono text-soft">{lasts}</span>
    </div>
  );
}

/** Cómo va el medley de punta a punta. */
export function OrderCard({ draft, change, known }: OrderCardProps) {
  const reorder = useReorder((from, to) => change((now) => withMoved(now, from, to)));
  const { all, parts, lasts } = whole(draft, known);
  const quiet = clashing(draft, known);
  return (
    <Card
      title="Cómo va"
      aside={parts.length > 0 && <span className="font-mono text-soft">{lasts}</span>}
    >
      {parts.length === 0 ? (
        <Hint>Las partes que toques aparecen acá. Después las podés arrastrar o quitar.</Hint>
      ) : (
        <>
          <Strip parts={parts} className="hidden h-10 lg:flex" />
          <ol
            ref={reorder.list}
            aria-label="Orden del medley"
            className={quiet.length > 0 ? "" : "-mb-2"}
          >
            {all.map((one, index) => (
              <li
                // biome-ignore lint/suspicious/noArrayIndexKey: la misma parte puede ir varias veces.
                key={index}
                {...reorder.row(index)}
                className="group relative pb-2 data-held:z-10"
              >
                <div
                  data-tone={one?.tone}
                  className="clip flex min-h-14 items-center rounded-xl group-data-held:shadow-2xl group-data-held:shadow-black"
                >
                  <button
                    type="button"
                    {...reorder.handle(index)}
                    aria-label={`Mover ${one?.name ?? "la parte"}`}
                    title="Arrastrala, o usá las flechas del teclado"
                    className="grid w-11 shrink-0 cursor-grab touch-none place-items-center self-stretch rounded-l-xl opacity-60 group-data-held:cursor-grabbing group-data-held:opacity-100"
                  >
                    <GripVertical aria-hidden className="size-5" />
                  </button>
                  <span className="w-6 shrink-0 font-mono text-sm font-semibold">{index + 1}</span>
                  <span className="min-w-0 flex-1 py-2">
                    <span className="block leading-tight font-semibold tracking-tight wrap-anywhere">
                      {one?.name ?? "No está en este equipo"}
                    </span>
                    <span className="mt-0.5 block truncate text-sm text-soft">
                      {one && `${one.title} · ${bars(one.bars)}`}
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Quitar ${one?.name ?? "la parte"} del lugar ${index + 1}`}
                    onClick={() => change((now) => withoutPiece(now, index))}
                    className="grid w-12 shrink-0 place-items-center self-stretch rounded-r-xl opacity-60 hover:opacity-100"
                  >
                    <X aria-hidden className="size-5" />
                  </button>
                </div>
              </li>
            ))}
          </ol>
          {quiet.length > 0 && (
            <Hint>
              {`En las partes de ${quiet.join(" y ")} el pad se calla solo: van en otro tono que el principio.`}
            </Hint>
          )}
        </>
      )}
    </Card>
  );
}
