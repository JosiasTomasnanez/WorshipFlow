import { ChevronRight, X } from "lucide-react";
import type { Recording } from "../song/recording";
import { type Splitting, splitter, useSplittings } from "./splitter";

/** Recién empezada, todavía no se sabe. */
const percent = ({ stage }: { stage: { part: number } }) =>
  stage.part > 0 ? `, ${Math.floor(stage.part * 100)} %` : "";

/** Cómo va, en pocas palabras. */
export function newsOf(one: Splitting): string {
  switch (one.step) {
    case "waiting":
      return "Espera para separarse";
    case "working":
      return `${one.paused ? "Separando, en pausa" : "Separando"}${percent(one)}`;
    case "failed":
      return "No se pudo separar";
    case "done":
      return "Ya está separada";
  }
}

const TONE = { waiting: "base", working: "verse", failed: "careful", done: "ready" } as const;

/** En el inicio: cómo van las que se están separando, y las que terminaron mientras se hacía otra cosa. */
export function SplitNews({ songs }: { songs: readonly Recording[] }) {
  const all = useSplittings();
  if (all.length === 0) return null;
  return (
    <ul aria-label="Separando" className="grid gap-2.5">
      {all.map((one) => {
        // Mientras tanto le pudieron cambiar el nombre.
        const title = songs.find(({ id }) => id === one.id)?.title ?? one.title;
        const over = one.step === "done" || one.step === "failed";
        return (
          <li key={one.id} data-tone={TONE[one.step]} className="key flex min-w-0 rounded-2xl">
            <a
              href={one.step === "done" ? `#ajustar/${one.id}` : `#separar/${one.id}`}
              onClick={() => one.step === "done" && splitter.forget(one.id)}
              className="grid min-h-16 min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-2xl py-2.5 pr-3 pl-4"
            >
              <span className="min-w-0">
                <span className="line-clamp-2 leading-tight font-semibold tracking-tight wrap-anywhere">
                  {title}
                </span>
                <span role="status" className="mt-0.5 block text-[0.8125rem] text-bright">
                  {newsOf(one)}
                </span>
              </span>
              {!over && <ChevronRight aria-hidden className="size-5 text-soft" />}
              {one.step === "working" && (
                <span className="col-span-full mt-2 block h-1 overflow-hidden rounded-full bg-white/10">
                  <span
                    className="block size-full origin-left rounded-full bg-bright transition-transform duration-200"
                    style={{ transform: `scaleX(${one.stage.part})` }}
                  />
                </span>
              )}
            </a>
            {over && (
              <button
                type="button"
                aria-label={`Quitar el aviso de ${title}`}
                onClick={() => splitter.forget(one.id)}
                className="grid w-12 shrink-0 place-items-center rounded-2xl text-soft"
              >
                <X aria-hidden className="size-5" />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
