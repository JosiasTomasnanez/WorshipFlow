import { ListPlus, Pencil, SkipForward, X } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import type { Notation } from "../song/chords";
import { toneOf } from "../song/tone";
import { Button } from "../ui/button";
import { Sheet } from "../ui/sheet";
import { TouchButton } from "../ui/touch-button";
import type { ListHands } from "./hands";
import { arrival, type Coming, facts, HOOKED, type Lineup } from "./lineup";

interface ListSheetProps {
  lineup: Lineup;
  program: ListHands;
  coming: Coming | null;
  notation: Notation;
  /** Para pasar a los datos de la canción. */
  tabs: ReactNode;
  /** Sumar una que no estaba. Sin esto, no entra ninguna más. */
  onAdd?: (() => void) | undefined;
  /** Cambiar el orden o sacar canciones, con todo parado. Sin esto no se cambia nada. */
  onEdit?: (() => void) | undefined;
  /** Se maneja desde otro equipo. */
  watching?: boolean;
  onClose: () => void;
}

/** El repertorio a mano mientras se toca: por dónde van, qué viene, y a cuál se quiere pasar. */
export function ListSheet(props: ListSheetProps) {
  const { lineup, program, coming, notation, tabs, onAdd, onEdit, onClose } = props;
  const { watching = false } = props;
  const { at, next, sounding } = program;
  const list = useRef<HTMLOListElement>(null);
  // En una lista larga, la que está sonando puede quedar más abajo.
  useEffect(() => {
    list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <Sheet title={lineup.title} detail={lineup.detail} onClose={onClose} letKeys>
      {(close) => (
        <>
          {tabs}
          <ol ref={list} aria-label="Repertorio" className="grid gap-2">
            {lineup.rows.map((row, index) => {
              const { id, title, note, song, moment, pass } = row;
              const first = song?.sections[0];
              const here = index === at;
              const after = index === next && !here;
              const hooked = pass !== "wait" && index < lineup.rows.length - 1;
              return (
                <li
                  key={id}
                  data-tone={moment ? "endless" : first ? toneOf(first) : "careful"}
                  className={`overflow-hidden rounded-2xl inset-ring ${here ? "bg-white/14 inset-ring-soft" : "bg-deep inset-ring-line"}`}
                >
                  <button
                    type="button"
                    disabled={!song || watching}
                    aria-current={here || undefined}
                    onClick={() => {
                      program.pick(index);
                      // Con la música sonando quedó como la que sigue, y falta decidir si pasa ahora.
                      if (!sounding) close();
                    }}
                    className="flex w-full scroll-m-24 items-start gap-3 px-3.5 py-3 text-left outline-offset-[-3px] transition enabled:hover:bg-white/4 enabled:active:bg-white/8"
                  >
                    <span className="mt-0.75 w-5 shrink-0 text-right font-mono text-[0.8125rem] text-soft">
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3">
                        <span
                          className={`text-lg leading-tight font-semibold tracking-tight wrap-anywhere ${song ? "" : "text-soft"}`}
                        >
                          {title}
                        </span>
                        {here ? (
                          <Mark>{sounding ? "Suena" : "Ahora"}</Mark>
                        ) : (
                          after && coming && <Mark tone>{arrival(coming)}</Mark>
                        )}
                      </span>
                      <span
                        className={`mt-1 block text-[0.875rem] leading-snug ${song ? "text-soft" : "text-bright"}`}
                      >
                        {facts(row, notation)}
                        {hooked && ` · ${HOOKED[pass].toLowerCase()}`}
                      </span>
                      {note && (
                        <span className="mt-1.5 block text-[0.9375rem] leading-snug wrap-anywhere">
                          {note}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="grid gap-2 empty:hidden">
            {onAdd && (
              <Button
                icon={ListPlus}
                aria-haspopup="dialog"
                onClick={onAdd}
                className="min-h-12! text-base!"
              >
                Otra canción
              </Button>
            )}
            {onEdit && (
              <Button
                icon={Pencil}
                disabled={sounding}
                onClick={onEdit}
                className="min-h-12! text-base!"
              >
                {sounding ? "Se cambia con la música en pausa" : "Cambiar el repertorio"}
              </Button>
            )}
          </div>
          {/* Siempre en el mismo lugar: al elegir otra, los renglones no se corren abajo del dedo. */}
          {sounding && coming && !watching && (
            <div className="sticky bottom-0 -mb-4 bg-ground pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <PassNow coming={coming} program={program} />
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}

/** Sin esperar a que termine la que suena. */
function PassNow({ coming, program }: { coming: Coming; program: ListHands }) {
  const { hurrying, song, title } = coming;
  const [first] = song.sections;
  const Icon = hurrying ? X : SkipForward;
  return (
    <TouchButton
      means={hurrying ? "cancelar" : `pasar a ${title}`}
      data-tone={first && toneOf(first)}
      onTap={() => (hurrying ? program.cancel() : program.passNow())}
      className={`flex min-h-16 w-full items-center justify-center gap-3.5 rounded-2xl px-5 text-left leading-tight ${hurrying ? "key" : "key-lit"}`}
    >
      <Icon aria-hidden className={`size-6 shrink-0 ${hurrying ? "" : "fill-current"}`} />
      <span className="min-w-0">
        <span className="block text-lg font-semibold tracking-tight">
          {hurrying ? "Cancelar" : "Pasar ahora"}
        </span>
        <span className="mt-0.5 block truncate text-[0.9375rem] font-medium opacity-80">
          {hurrying ? `Ya viene ${title}` : `a ${title}`}
        </span>
      </span>
    </TouchButton>
  );
}

const Mark = ({ tone = false, children }: { tone?: boolean; children: ReactNode }) => (
  <span
    className={`shrink-0 rounded-md px-1.5 py-1 text-[0.8125rem] leading-none font-semibold ${tone ? "bg-bright/16 text-bright" : "bg-white/14 text-ink"}`}
  >
    {children}
  </span>
);
