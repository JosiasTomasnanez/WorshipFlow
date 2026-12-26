import { PencilLine, Plus } from "lucide-react";
import { Disc } from "../home/disc";
import { useWhole } from "../home/next-setlist";
import { headline, type Setlist } from "../song/setlist";
import { minutes } from "../ui/time";
import { type About, lastingAll, songCount } from "./about";

interface SetlistRowProps {
  setlist: Setlist;
  songs: ReadonlyMap<string, About>;
  now: Date;
}

/** Un repertorio en una lista: se toca y queda listo para empezar. */
export function SetlistRow({ setlist, songs, now }: SetlistRowProps) {
  const { id, entries } = setlist;
  const whole = useWhole(setlist, songs);
  const { title, detail } = headline(setlist, now);
  const empty = entries.length === 0;
  const lasts = minutes(lastingAll(entries, songs));
  const facts = [detail, ...(empty ? ["Todavía sin canciones"] : [songCount(entries), lasts])];
  return (
    <li className="flex overflow-hidden rounded-2xl bg-deep inset-ring inset-ring-line">
      <a
        href={`${empty ? "#repertorio" : "#vivo"}/${id}`}
        className="flex min-w-0 flex-1 items-center gap-3.5 p-3 pr-2 outline-offset-[-3px] transition hover:bg-white/4 active:bg-white/8"
      >
        <Disc
          songs={whole}
          record={id}
          {...{ lines: 72, inner: 44, thick: 3 }}
          className="w-14 shrink-0"
        />
        <span className="min-w-0">
          <span className="line-clamp-2 text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
            {title}
          </span>
          <span className="mt-1 block truncate text-[0.875rem] leading-snug text-soft">
            {facts.filter(Boolean).join(" · ")}
          </span>
        </span>
      </a>
      <a
        href={`#repertorio/${id}`}
        aria-label={`Cambiar ${title}`}
        className="grid w-14 shrink-0 place-items-center text-soft outline-offset-[-3px] transition hover:bg-white/4 hover:text-ink active:bg-white/8"
      >
        <PencilLine aria-hidden className="size-5.5" />
      </a>
    </li>
  );
}

const NOTHING: readonly never[] = [];

interface FirstSetlistProps {
  /** En una compu tiene una columna para él solo. */
  tall?: boolean;
}

/** Cuando todavía no hay ninguno: un disco vacío, y por dónde se empieza. */
export const FirstSetlist = ({ tall = false }: FirstSetlistProps) => (
  <a
    href="#repertorio/nuevo"
    className={`group flex items-center gap-4 rounded-3xl p-4 inset-ring inset-ring-line transition active:scale-[0.99] ${tall ? "desk:flex-col desk:gap-7 desk:px-8 desk:py-10 desk:text-center" : ""}`}
  >
    <Disc
      songs={NOTHING}
      {...{ lines: 0, inner: 84, thick: 1 }}
      className={`w-20 shrink-0 ${tall ? "desk:w-full desk:max-w-[min(100%,46dvh)]" : ""}`}
    >
      <Plus aria-hidden className="size-[30%] text-soft transition-colors group-hover:text-ink" />
    </Disc>
    <span>
      <span
        className={`block text-xl leading-tight font-semibold tracking-tight ${tall ? "desk:text-3xl" : ""}`}
      >
        Armar un repertorio
      </span>
      <span className="mt-1 block text-[0.9375rem] leading-snug text-soft text-pretty">
        Las canciones de una reunión, en orden y listas para tocar seguidas.
      </span>
    </span>
  </a>
);
