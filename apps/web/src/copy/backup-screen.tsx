import { Archive, CircleCheck } from "lucide-react";
import { useEffect, useState } from "react";
import type { Setlist } from "../song/setlist";
import { useAllSetlists, useAllSongs } from "../song/use-saved";
import { Button } from "../ui/button";
import { CheckRow } from "../ui/check-row";
import { PANEL, Page, Title } from "../ui/page";
import { shell } from "../ui/shell";
import { sizeText } from "../ui/size-text";
import {
  type Listed,
  markOfRest,
  type Noted,
  noted,
  noteSaved,
  type Standing,
  split,
  standingText,
  survey,
} from "./backup";
import { CarryButton, sends, useCarry } from "./carry";
import type { CopiedWord } from "./format";
import { copyPiece, packedVoice } from "./make-copy";

/** Todo lo que hay en este equipo, y qué falta guardar. */
interface Everything {
  before: Noted | null;
  songs: readonly Listed[];
  setlists: readonly Setlist[];
  voice: readonly CopiedWord[];
  /** Cómo están los repertorios y la voz guía. */
  rest: string;
}

/** Guardar todo en otro lado, por si a este equipo le pasa algo. */
export function BackupScreen() {
  const songs = useAllSongs();
  const setlists = useAllSetlists();
  const [all, setAll] = useState<Everything | null>(null);
  const [pieces, setPieces] = useState<readonly (readonly Listed[])[] | null>(null);
  useEffect(() => {
    if (!songs || !setlists) return;
    let gone = false;
    const gather = async (): Promise<Everything> => {
      const before = noted();
      const voice = await packedVoice().catch(() => []);
      const rest = markOfRest(setlists, voice);
      return { before, songs: await survey(songs, before), setlists, voice, rest };
    };
    void gather().then((found) => !gone && setAll(found));
    return () => {
      gone = true;
    };
  }, [songs, setlists]);
  if (!all) {
    return (
      <Page>
        <Title>Copia de todo</Title>
        <p role="status" className="text-lg text-soft">
          Mirando qué falta guardar
        </p>
      </Page>
    );
  }
  return pieces ? (
    <Saving all={all} pieces={pieces} />
  ) : (
    <Choosing all={all} onChosen={(songs) => setPieces(split(songs))} />
  );
}

const WHERE = "Guardala fuera de este equipo: en Drive, en una compu o en un pendrive.";

const STANDING: Record<Standing, string> = {
  new: "Sin guardar",
  changed: "Cambió desde la última copia",
  kept: "Ya está guardada",
};

interface ChoosingProps {
  all: Everything;
  onChosen: (songs: readonly Listed[]) => void;
}

function Choosing({ all, onChosen }: ChoosingProps) {
  const { before, songs, setlists, voice, rest } = all;
  const [picked, setPicked] = useState<ReadonlySet<string>>(
    () => new Set(songs.filter(({ standing }) => standing !== "kept").map(({ id }) => id)),
  );
  const chosen = songs.filter(({ id }) => picked.has(id));
  const full = chosen.length === songs.length;
  const weight = chosen.reduce((sum, { size }) => sum + size, 0);
  const files = split(chosen).length;
  const others = [setlists.length > 0 && "los repertorios", voice.length > 0 && "la voz guía"]
    .filter(Boolean)
    .join(" y ");
  if (songs.length === 0 && !others) {
    return (
      <Page>
        <Title>Copia de todo</Title>
        <p className="max-w-prose text-lg text-soft">
          Todavía no hay nada para guardar. Cuando cargues canciones, desde acá las guardás todas
          juntas.
        </p>
      </Page>
    );
  }
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
  };
  const status = standingText(songs, before, rest !== before?.rest);
  return (
    <Page>
      <Title>Copia de todo</Title>
      <p className="-mt-2 max-w-prose text-lg text-soft text-pretty flat:mt-0 flat:text-base">
        {`Si a este equipo le pasa algo, con la copia se recupera todo: las canciones con sus pistas, la letra y la mezcla${others && `, y también ${others}`}.`}
      </p>
      <p role="status" className="max-w-prose text-pretty">
        {status}
      </p>
      {(chosen.length > 0 || others) && (
        <div className="grid gap-2 sm:justify-items-start">
          <Button main icon={Archive} onClick={() => onChosen(chosen)}>
            {chosen.length === 0
              ? `Guardar solo ${others}`
              : `Guardar ${chosen.length === 1 ? "una canción" : `${chosen.length} canciones`}, ${sizeText(weight)}`}
          </Button>
          {files > 1 && (
            <p className="text-[0.9375rem] text-soft">
              {`Va en ${files} archivos, que se guardan de a uno.`}
            </p>
          )}
        </div>
      )}
      {songs.length > 0 && (
        <section aria-label="Canciones" className="grid gap-2.5">
          <div className="flex min-h-11 items-center justify-between gap-4">
            <h2 className="text-[0.9375rem] text-soft">Qué canciones van</h2>
            <button
              type="button"
              onClick={() => setPicked(new Set(full ? [] : songs.map(({ id }) => id)))}
              className="min-h-11 px-1 font-semibold"
            >
              {full ? "Sacar todas" : "Elegir todas"}
            </button>
          </div>
          <ul className="grid gap-2.5 sm:grid-cols-2">
            {songs.map(({ id, title, size, standing }) => (
              <CheckRow
                key={id}
                title={title}
                detail={`${STANDING[standing]} · ${sizeText(size)}`}
                on={picked.has(id)}
                onToggle={() => toggle(id)}
              />
            ))}
          </ul>
        </section>
      )}
      <p className="max-w-prose text-[0.9375rem] leading-snug text-soft text-pretty">
        Los pedales, las salidas y la carpeta de Drive son de cada equipo, y no van en la copia.
      </p>
    </Page>
  );
}

interface SavingProps {
  all: Everything;
  pieces: readonly (readonly Listed[])[];
}

function Saving({ all, pieces }: SavingProps) {
  /** Todos llevan la misma fecha: son una sola copia. */
  const [now] = useState(() => new Date());
  const [at, setAt] = useState(0);
  const piece = pieces[at];
  if (!piece) return <Finished files={pieces.length} />;
  return (
    <Piece
      key={at}
      all={all}
      songs={piece}
      at={at}
      of={pieces.length}
      now={now}
      onSaved={() => setAt(at + 1)}
    />
  );
}

/** Primero el año, así en cualquier carpeta quedan ordenadas. Con guiones se leería como el nombre de una canción. */
const dated = (now: Date) =>
  [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join(".");

interface PieceProps {
  all: Everything;
  songs: readonly Listed[];
  at: number;
  of: number;
  now: Date;
  onSaved: () => void;
}

function Piece({ all, songs, at, of, now, onSaved }: PieceProps) {
  const { setlists, voice, rest } = all;
  const which = of > 1 ? `, ${at + 1} de ${of}` : "";
  const contents = {
    songs: songs.map(({ id }) => id),
    setlists,
    voice: at === 0 ? voice : undefined,
  };
  const carry = useCarry(
    (options) => copyPiece(`Copia ${dated(now)}${which}`, contents, now, options),
    () => {
      noteSaved(songs, rest, now);
      onSaved();
    },
  );
  return (
    <Page>
      <Title arrived>{of > 1 ? `Archivo ${at + 1} de ${of}` : "Guardar la copia"}</Title>
      {at > 0 && (
        <p role="status" className="flex gap-2.5 text-soft">
          <CircleCheck aria-hidden className="size-6 shrink-0 text-ink" />
          {at === 1 ? "El primero ya está guardado." : `Los ${at} primeros ya están guardados.`}
        </p>
      )}
      <p className="-mt-2 max-w-prose text-lg text-soft text-pretty">
        {sends ? "Mandala fuera de este equipo: a Drive, a una compu o a un pendrive." : WHERE}
      </p>
      <div className="grid gap-4 sm:max-w-md">
        <CarryButton carry={carry} name={of > 1 ? `el ${at + 1} de ${of}` : undefined} />
      </div>
      {songs.length > 0 && (
        <section aria-label="Qué lleva" className={PANEL}>
          <h2 className="text-[0.9375rem] text-soft">Qué lleva</h2>
          <ul className="mt-2 grid gap-1.5 leading-snug">
            {songs.map(({ id, title }) => (
              <li key={id} className="wrap-anywhere">
                {title}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}

const Finished = ({ files }: { files: number }) => (
  <Page tone="ready">
    <div className="-order-2">
      <CircleCheck aria-hidden className="mb-4 size-14 text-bright flat:mb-2 flat:size-9" />
      <Title arrived>Copia guardada</Title>
    </div>
    {!shell && !sends && (
      <p data-tone="careful" className="max-w-prose text-lg text-bright text-pretty">
        {`Va a aparecer en las descargas de este equipo. ${files === 1 ? "Pasala" : "Pasá los archivos"} a otro lado: si el equipo se rompe, ahí también se ${files === 1 ? "pierde" : "pierden"}.`}
      </p>
    )}
    <p className="max-w-prose text-lg text-soft text-pretty">
      {files === 1
        ? "Para recuperarla, en este equipo o en otro, entrá a «Cargar una canción» y elegí ese archivo, sin descomprimirlo."
        : `Para recuperarla, en este equipo o en otro, entrá a «Cargar una canción» y elegí los ${files} archivos juntos, sin descomprimirlos.`}
    </p>
    <p className="max-w-prose text-lg text-soft text-pretty">
      La próxima vez solo hace falta guardar lo nuevo. No borres las de antes: entre todas está
      completa.
    </p>
    <a
      href="#inicio"
      className="key inline-flex min-h-14 items-center self-start rounded-2xl px-8 text-lg font-semibold tracking-tight"
    >
      Listo
    </a>
  </Page>
);
