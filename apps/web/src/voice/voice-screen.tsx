import { Mic, Play, Smartphone, Square, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { CopySheet } from "../copy/copy-sheet";
import { copyVoice } from "../copy/make-copy";
import { mainTempo } from "../song/grid";
import type { Recording } from "../song/recording";
import { useSongs } from "../song/use-saved";
import { Button } from "../ui/button";
import { PANEL, Page, Title } from "../ui/page";
import { Sheet } from "../ui/sheet";
import type { Wording } from "./names";
import { type OwnWord, ownWords, wanted } from "./own";
import { preview } from "./preview";
import { RecorderScreen } from "./recorder-screen";

/** La voz guía dicha por el equipo: qué palabras hay, y grabarlas. */
export function VoiceScreen() {
  const songs = useSongs();
  const [words, setWords] = useState<readonly OwnWord[] | null>(null);
  const refresh = useCallback(() => {
    ownWords.all().then(setWords, () => setWords((now) => now ?? []));
  }, []);
  useEffect(refresh, [refresh]);
  const [saying, setSaying] = useState<{ words: readonly Wording[]; turn: number } | null>(null);
  if (!songs || !words) return null;
  if (saying) {
    return (
      <RecorderScreen
        key={saying.turn}
        words={saying.words}
        onRetry={() => setSaying({ ...saying, turn: saying.turn + 1 })}
        onClose={() => {
          setSaying(null);
          refresh();
        }}
      />
    );
  }
  return (
    <Words
      songs={songs}
      recorded={new Set(words.map(({ id }) => id))}
      onRecord={(words) => setSaying({ words, turn: 0 })}
      onForget={() => ownWords.replace([]).then(refresh, refresh)}
    />
  );
}

interface WordsProps {
  songs: readonly Recording[];
  recorded: ReadonlySet<string>;
  onRecord: (words: readonly Wording[]) => void;
  onForget: () => void;
}

function Words({ songs, recorded, onRecord, onForget }: WordsProps) {
  const { numbers, used, others } = wanted(
    songs.map(({ parts, tempo }) => ({
      parts: parts.map(({ name }) => name),
      beatsPerBar: mainTempo(tempo)?.beatsPerBar ?? 0,
    })),
  );
  const [playing, setPlaying] = useState<string | null>(null);
  const [open, setOpen] = useState<"copy" | "forget" | null>(null);
  const hush = useRef<(() => void) | null>(null);
  useEffect(() => () => hush.current?.(), []);
  const play = (key: string, what: string | number) => {
    hush.current?.();
    hush.current = null;
    if (playing === key) return setPlaying(null);
    setPlaying(key);
    hush.current = preview(what, () => setPlaying((now) => (now === key ? null : now)));
  };
  const record = (words: readonly Wording[]) => {
    hush.current?.();
    onRecord(words);
  };

  const needed = [...numbers, ...(used.length > 0 ? used : others)];
  const missing = needed.filter(({ key }) => !recorded.has(key));
  const lists = [
    { title: "La cuenta", words: numbers },
    { title: "Las partes de tus canciones", words: used },
    { title: used.length > 0 ? "Otras partes" : "Las partes", words: others },
  ].filter(({ words }) => words.length > 0);
  return (
    <Page>
      <div className="-order-2">
        <Title>Voz guía</Title>
        <p className="mt-3 max-w-prose text-lg text-soft text-pretty">
          Grabala con la voz de ustedes: los números y el nombre de cada parte. Al tocar, la app los
          dice justo en el golpe. Lo que no graben lo dice la voz de la app.
        </p>
      </div>
      <section aria-label="Grabar" className={`${PANEL} space-y-5`}>
        <div>
          <h2 className="text-lg font-semibold tracking-tight">
            {headline(recorded.size, missing.length)}
          </h2>
          <p className="mt-0.5 max-w-prose text-soft text-pretty">
            {missing.length > 0
              ? "Se dicen de corrido, sin tocar nada: aparece una, la decís, y pasa a la que sigue. Mejor en un lugar silencioso, y como al contar: corto y con ganas."
              : "Si alguna no quedó bien, tocá su micrófono y decila de nuevo."}
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          {missing.length > 0 && (
            <Button main icon={Mic} onClick={() => record(missing)}>
              {recorded.size === 0
                ? "Empezar a grabar"
                : `Grabar ${missing.length === 1 ? "la que falta" : `las ${missing.length} que faltan`}`}
            </Button>
          )}
          <Button
            icon={playing === "" ? Square : Play}
            aria-pressed={playing === ""}
            onClick={() => play("", used[0]?.name ?? "Coro")}
          >
            Escuchar cómo queda
          </Button>
        </div>
      </section>
      {lists.map(({ title, words }) => (
        <section key={title} aria-label={title} className="space-y-2">
          <h2 className="text-[0.9375rem] text-soft">{title}</h2>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {words.map((word) => (
              <Row
                key={word.key}
                word={word}
                own={recorded.has(word.key)}
                playing={playing === word.key}
                onPlay={() => play(word.key, words === numbers ? Number(word.key) : word.name)}
                onRecord={() => record([word])}
              />
            ))}
          </ul>
        </section>
      ))}
      {recorded.size > 0 && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <Button
            icon={Smartphone}
            aria-haspopup="dialog"
            onClick={() => setOpen("copy")}
            className="min-h-12! text-base!"
          >
            Llevarla a otro equipo
          </Button>
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setOpen("forget")}
            className="inline-flex min-h-12 items-center gap-2.5 text-soft transition hover:text-ink"
          >
            <Trash2 aria-hidden className="size-5" />
            Volver a la voz de la app
          </button>
        </div>
      )}
      {open === "copy" && (
        <CopySheet
          title="Llevarla a otro equipo"
          detail="Todas las palabras que grabaron van en un archivo chico."
          make={() => copyVoice()}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "forget" && (
        <Sheet
          title="¿Borrar lo que grabaron?"
          detail="Las canciones quedan como están, y las partes las anuncia la voz de la app."
          onClose={() => setOpen(null)}
        >
          {(close) => (
            <div className="grid gap-3">
              <Button
                icon={Trash2}
                onClick={() => {
                  onForget();
                  close();
                }}
              >
                Borrarlo
              </Button>
              <Button main onClick={close}>
                Dejarlo
              </Button>
            </div>
          )}
        </Sheet>
      )}
    </Page>
  );
}

function headline(recorded: number, missing: number): string {
  // Entre una y otra pasan unos dos segundos.
  if (recorded === 0) {
    return `Son ${missing} palabras, ${missing > 25 ? "un par de minutos" : "menos de un minuto"}`;
  }
  const have = recorded === 1 ? "1 grabada" : `${recorded} grabadas`;
  if (missing === 0) return `${have}: están todas`;
  return `${have}, ${missing === 1 ? "falta 1" : `faltan ${missing}`}`;
}

interface RowProps {
  word: Wording;
  own: boolean;
  playing: boolean;
  onPlay: () => void;
  onRecord: () => void;
}

const SMALL = "key grid size-11 shrink-0 place-items-center rounded-xl";

const Row = ({ word: { name, known }, own, playing, onPlay, onRecord }: RowProps) => (
  <li className="flex min-h-14 items-center gap-2 rounded-xl bg-deep py-1.5 pr-1.5 pl-3.5 inset-ring inset-ring-line">
    <div className="min-w-0 grow leading-snug">
      <p className="font-semibold break-words">{name}</p>
      <p className="text-sm text-soft">
        {own ? "Grabada" : known ? "Voz de la app" : "Sin grabar, no se anuncia"}
      </p>
    </div>
    {(own || known) && (
      <button
        type="button"
        aria-label={`Escuchar ${name}`}
        aria-pressed={playing}
        onClick={onPlay}
        className={SMALL}
      >
        {playing ? (
          <Square aria-hidden className="size-5" />
        ) : (
          <Play aria-hidden className="size-5" />
        )}
      </button>
    )}
    <button type="button" aria-label={`Grabar ${name}`} onClick={onRecord} className={SMALL}>
      <Mic aria-hidden className="size-5" />
    </button>
  </li>
);
