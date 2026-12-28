import { Check, Play, Smartphone, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { CopySheet } from "../copy/copy-sheet";
import { copySong } from "../copy/make-copy";
import { Disc } from "../home/disc";
import { glance } from "../home/glance";
import { forgetClick } from "../live/click";
import { forgetMix } from "../live/mix";
import { forgetPadPlan } from "../live/pad-plan";
import { NoSong } from "../no-song";
import { forgetUnfinished } from "../song/arrangements";
import { savedNotation } from "../song/chords";
import { removeSong } from "../song/library";
import { forgetNotes } from "../song/notes";
import { type Recording, UNTITLED } from "../song/recording";
import { using } from "../song/setlist";
import { wholeOf } from "../song/split";
import { useSetlists, useSong } from "../song/use-saved";
import { useQuiet } from "../split/use-quiet";
import { Button } from "../ui/button";
import { Page } from "../ui/page";
import { Sheet } from "../ui/sheet";
import { ClickCard } from "./click-card";
import { Field } from "./field";
import { HourField } from "./hour-field";
import { KeyCard } from "./key-card";
import { ListenBar } from "./listen-bar";
import { LyricsCard } from "./lyrics-card";
import { MannerCard } from "./manner-card";
import { MedleyCard } from "./medley-card";
import { PartsCard } from "./parts-card";
import { ScoreCard } from "./score-card";
import { SplitCard } from "./split-card";
import { ThemesField } from "./themes-field";
import { TracksCard } from "./tracks-card";
import { useListen } from "./use-listen";
import { useRecording } from "./use-recording";

interface AdjustScreenProps {
  id: string;
  /** El repertorio desde el que se vino a ajustarla. */
  from: string;
}

/** Una canción cargada: se revisa lo que se encontró solo, y se le pone la letra. */
export function AdjustScreen({ id, from }: AdjustScreenProps) {
  const recording = useSong(id);
  if (recording === undefined) return null;
  return recording ? <Adjust loaded={recording} from={from} /> : <NoSong />;
}

interface AdjustProps extends Pick<AdjustScreenProps, "from"> {
  loaded: Recording;
}

function Adjust({ loaded, from }: AdjustProps) {
  const { recording, outlines, unsaved, edit, forget } = useRecording(loaded);
  const listen = useListen(recording);
  useQuiet(listen.on);
  const [notation] = useState(savedNotation);
  const [open, setOpen] = useState<"copy" | "remove" | null>(null);
  const setlists = useSetlists() ?? [];
  const { id, title, credits, score, medley } = recording;
  const cover = useMemo(() => [glance(recording).parts], [recording]);
  const shared = { recording, edit, listen, notation };
  const tone = (
    <>
      <KeyCard {...shared} />
      <MannerCard {...shared} />
    </>
  );
  const tracks = (
    <div className="order-last lg:order-none">
      <TracksCard {...shared} outlines={outlines} />
    </div>
  );
  return (
    <Page
      wide
      action={
        <a
          href={`#${from || `tocar/${id}`}`}
          className="key-lit inline-flex min-h-12 items-center gap-2.5 rounded-xl px-6 text-lg font-semibold tracking-tight"
        >
          {from ? (
            <Check aria-hidden className="size-5 stroke-3" />
          ) : (
            <Play aria-hidden className="size-5 fill-current" />
          )}
          {from ? "Listo" : "Tocar"}
        </a>
      }
    >
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-5">
        <div className="min-w-0">
          <Field
            label="Nombre de la canción"
            value={title === UNTITLED ? "" : title}
            placeholder="Nombre de la canción"
            longest={100}
            grows
            onDone={(text) => edit((now) => ({ ...now, title: text || UNTITLED }))}
            className="text-3xl leading-tight font-bold tracking-[-0.03em] sm:text-4xl"
          />
          <Field
            label="De quién es"
            value={credits}
            placeholder="De quién es"
            longest={120}
            onDone={(text) => edit((now) => ({ ...now, credits: text }))}
            className="mt-1 w-full text-lg text-soft"
          />
          <ThemesField recording={recording} edit={edit} />
          <HourField recording={recording} edit={edit} />
        </div>
        <Disc
          songs={cover}
          record={id}
          {...{ lines: 84, inner: 46, thick: 2.4 }}
          className="w-20 sm:w-32"
        />
      </header>
      {unsaved && (
        <p role="alert" data-tone="no" className="text-lg leading-snug text-bright">
          Los últimos cambios no se pudieron guardar. Puede que este equipo se haya quedado sin
          lugar: borrá algo y cambiá cualquier cosa de nuevo.
        </p>
      )}
      {/* En un celu va todo seguido, y las pistas al final: es lo que menos se toca. */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-5">
        <div className="contents lg:flex lg:min-w-0 lg:flex-1 lg:flex-col lg:gap-5">
          {score ? (
            <ScoreCard {...shared} from={from} />
          ) : (
            <>
              {wholeOf(recording) && <SplitCard recording={recording} from={from} />}
              {medley ? (
                <MedleyCard recording={recording} medley={medley} from={from} />
              ) : (
                <ClickCard {...shared} ready={outlines !== null} />
              )}
              {tone}
              {tracks}
            </>
          )}
        </div>
        <div className="contents lg:flex lg:min-w-0 lg:flex-1 lg:flex-col lg:gap-5">
          {score ? (
            <>
              {tone}
              {tracks}
            </>
          ) : (
            <>
              <PartsCard {...shared} outlines={outlines} />
              <LyricsCard {...shared} />
            </>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-4">
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => {
            listen.stop();
            setOpen("copy");
          }}
          className="inline-flex min-h-11 items-center gap-2.5 px-4 font-semibold text-soft hover:text-ink"
        >
          <Smartphone aria-hidden className="size-5" />
          Llevarla a otro equipo
        </button>
        <button
          type="button"
          data-tone="no"
          aria-haspopup="dialog"
          onClick={() => setOpen("remove")}
          className="inline-flex min-h-11 items-center gap-2.5 px-4 font-semibold text-bright"
        >
          <Trash2 aria-hidden className="size-5" />
          Borrar la canción
        </button>
      </div>
      <ListenBar recording={recording} listen={listen} />
      {open === "copy" && (
        <CopySheet
          title="Llevarla a otro equipo"
          detail="La canción va entera en un archivo: las pistas, la letra, las partes y la mezcla."
          make={(options) => copySong(id, options)}
          onClose={() => setOpen(null)}
        />
      )}
      {open === "remove" && (
        <RemoveSheet
          title={title}
          used={using(setlists, id).length}
          onRemove={async () => {
            listen.stop();
            forget();
            await removeSong(id);
            forgetMix(id);
            forgetClick(id);
            forgetPadPlan(id);
            forgetNotes(id);
            forgetUnfinished(id);
            // En la lista ya no está, y con «atrás» no se puede volver a ella.
            location.replace("#inicio");
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </Page>
  );
}

interface RemoveSheetProps {
  title: string;
  /** En cuántos repertorios está. */
  used: number;
  onRemove: () => Promise<void>;
  onClose: () => void;
}

function RemoveSheet({ title, used, onRemove, onClose }: RemoveSheetProps) {
  const [state, setState] = useState<"asking" | "removing" | "failed">("asking");
  return (
    <Sheet
      title={`¿Borrar «${title}»?`}
      detail="Se borran de este equipo las pistas, la letra y todo lo que armaron. No se puede deshacer."
      onClose={onClose}
    >
      {(close) => (
        <div className="grid gap-2">
          {used > 0 && (
            <p data-tone="careful" className="mb-2 text-bright">
              {used === 1 ? "Está en un repertorio." : `Está en ${used} repertorios.`}
            </p>
          )}
          {state === "failed" && (
            <p role="alert" className="mb-2 text-soft">
              No se pudo borrar. Cerrá la app, volvé a abrirla y probá de nuevo.
            </p>
          )}
          <Button
            main
            data-tone="no"
            disabled={state === "removing"}
            onClick={() => {
              setState("removing");
              onRemove().catch(() => setState("failed"));
            }}
          >
            {state === "removing" ? "Borrando" : "Borrar"}
          </Button>
          <Button onClick={close}>Dejarla</Button>
        </div>
      )}
    </Sheet>
  );
}
