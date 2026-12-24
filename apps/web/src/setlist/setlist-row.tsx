import { ListMusic, PencilLine } from "lucide-react";
import { Fragment } from "react";
import { headline, type Setlist } from "../song/setlist";
import { minutes } from "../ui/time";
import { type About, lastingAll, songCount } from "./about";

interface SetlistRowProps {
  setlist: Setlist;
  songs: ReadonlyMap<string, About>;
  now: Date;
  /** Con las canciones que tiene: es el que viene. */
  full?: boolean;
}

/** Lo que entra en un renglón de cualquier celular. Pasa entero al que sigue, y no la mitad. */
const SHORT = 24;

/** Un repertorio en una lista: se toca y queda listo para empezar. */
export function SetlistRow({ setlist, songs, now, full = false }: SetlistRowProps) {
  const { id, entries } = setlist;
  const { title, detail } = headline(setlist, now);
  const empty = entries.length === 0;
  const lasts = minutes(lastingAll(entries, songs));
  const facts = [detail, ...(empty ? ["Todavía sin canciones"] : [songCount(entries), lasts])];
  const names = entries.map(
    (entry) => ("song" in entry && songs.get(entry.song)?.title) || entry.title,
  );
  return (
    <li className="flex overflow-hidden rounded-2xl bg-deep inset-ring inset-ring-line">
      <a
        href={`${empty ? "#repertorio" : "#vivo"}/${id}`}
        className="min-w-0 flex-1 p-3.5 pr-2 outline-offset-[-3px] transition hover:bg-white/4 active:bg-white/8 sm:p-4 sm:pr-2"
      >
        <span className="line-clamp-2 text-xl leading-tight font-semibold tracking-tight wrap-anywhere">
          {title}
        </span>
        <span className="mt-1 block truncate text-[0.875rem] leading-snug text-soft">
          {facts.filter(Boolean).join(" · ")}
        </span>
        {full && !empty && (
          <span className="mt-2 line-clamp-3 text-[0.9375rem] leading-snug">
            {names.map((name, index) => (
              <Fragment key={entries[index]?.id}>
                <span className={`mr-2 ${name.length > SHORT ? "" : "whitespace-nowrap"}`}>
                  {/* Con un espacio que no se corta, el número no queda solo al final de un renglón. */}
                  <span className="font-mono text-[0.8125rem] text-soft">
                    {`${index + 1}\u00a0`}
                  </span>
                  {name}
                </span>{" "}
              </Fragment>
            ))}
          </span>
        )}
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

/** Cuando todavía no hay ninguno: qué es, y por dónde se empieza. */
export const FirstSetlist = () => (
  <a
    href="#repertorio/nuevo"
    className="flex items-center gap-4 rounded-2xl border-2 border-dashed border-line p-4 transition hover:border-soft active:scale-[0.99]"
  >
    <ListMusic aria-hidden className="size-7 shrink-0 text-soft" />
    <span>
      <span className="block text-lg leading-tight font-semibold tracking-tight">
        Armar un repertorio
      </span>
      <span className="mt-1 block text-[0.9375rem] leading-snug text-soft">
        Las canciones de una reunión, en orden y listas para tocar seguidas.
      </span>
    </span>
  </a>
);
