import {
  ArrowRight,
  CircleHelp,
  CircleX,
  Files,
  FolderOpen,
  ListMusic,
  type LucideIcon,
  Plus,
  WifiOff,
} from "lucide-react";
import { type DragEvent, type ReactNode, useEffect, useId, useState } from "react";
import { unpack } from "../song/recording";
import { BackLink } from "../ui/back-link";
import { Button } from "../ui/button";
import { PANEL, Page, Title } from "../ui/page";
import { Sheet } from "../ui/sheet";
import { useStayPut } from "../ui/use-stay-put";
import { useWakeLock } from "../ui/use-wake-lock";
import { Wave } from "../ui/wave";
import { type Chosen, dropped, type Refused } from "./collect";
import type { LoadProgress, TrackProgress } from "./load-song";
import { LEFT, REFUSED } from "./reasons";
import { type Outcome, useLoader } from "./use-loader";

/**
 * Los tipos generales van porque un celu puede no saber qué es un archivo, y sin ellos lo muestra apagado.
 */
const ACCEPT = [
  "audio/*",
  "application/zip",
  "application/x-zip-compressed",
  "application/octet-stream",
  ".zip,.wav,.aif,.aiff,.flac,.mp3,.m4a,.aac",
].join();

const chosen = (files: FileList | null): Chosen[] =>
  [...(files ?? [])].map((file) => ({ path: file.webkitRelativePath || file.name, file }));

/** Elegir una canción de este equipo, y dejarla lista para tocar. `id` es el repertorio en el que va. */
export function LoadScreen({ id }: { id: string }) {
  const { state, start, cancel, again } = useLoader(id);
  const busy = state.step === "opening" || state.step === "loading";
  useWakeLock(busy);
  const { leave } = useStayPut(busy);
  const setlist = id && `#repertorio/${id}`;
  const back = setlist ? <BackLink href={setlist}>Repertorio</BackLink> : undefined;
  /** Se la revisa, y de ahí se vuelve al repertorio. */
  const review = (song: string) => `#ajustar/${song}${setlist.replace("#", "/")}`;

  // Lo más común: una sola canción, sin nada que contar. Se va derecho a revisarla.
  const [only] = state.step === "done" && state.refused.length === 0 ? state.outcomes : [];
  const ready = state.step === "done" && state.outcomes.length === 1 ? only?.song?.id : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: se sale una sola vez, cuando está lista.
  useEffect(() => {
    if (ready) leave(review(ready));
  }, [ready]);

  if (state.step === "choose") return <Choose onChoose={start} back={back} />;
  if (state.step === "opening") {
    return (
      <Page back={back}>
        <div role="status">
          <Title>Abriendo los archivos</Title>
        </div>
        <Button onClick={cancel} className="self-start">
          Cancelar
        </Button>
      </Page>
    );
  }
  if (state.step === "loading") return <Working {...state} onCancel={cancel} back={back} />;
  if (ready) return null;
  return <Results {...state} again={again} back={back} setlist={setlist} review={review} />;
}

interface ChooseProps {
  onChoose: (chosen: Promise<readonly Chosen[]>) => void;
  back: ReactNode;
}

function Choose({ onChoose, back }: ChooseProps) {
  const [help, setHelp] = useState(false);
  const [over, setOver] = useState(false);
  const files = useId();
  const folder = useId();
  /** Con un mouse se puede arrastrar, y también elegir una carpeta entera. */
  const [mouse] = useState(() => matchMedia("(hover: hover) and (pointer: fine)").matches);
  const drag = (event: DragEvent) => {
    event.preventDefault();
    setOver(event.type === "dragover");
  };
  return (
    <Page back={back}>
      <Title>Cargar una canción</Title>
      <p className="-mt-2 max-w-prose text-lg text-soft flat:mt-0 flat:text-base">
        Elegí el ZIP tal como te lo dieron. Si las pistas están sueltas, elegilas todas juntas.
      </p>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: arrastrar es otra forma de hacer lo mismo que los botones. */}
      <div
        onDragOver={drag}
        onDragLeave={drag}
        onDrop={(event) => {
          drag(event);
          onChoose(dropped(event.dataTransfer));
        }}
        className={`grid gap-3 sm:flex sm:flex-wrap sm:items-center ${mouse ? `rounded-[1.125rem] border-2 border-dashed p-6 transition-colors ${over ? "border-bright bg-white/5" : "border-line"}` : ""}`}
      >
        <Pick id={files} icon={Files} main onPick={onChoose}>
          Elegir archivos
        </Pick>
        {mouse && (
          <>
            <Pick id={folder} icon={FolderOpen} folder onPick={onChoose}>
              Elegir una carpeta
            </Pick>
            <p className="px-2 text-soft">o arrastralos hasta acá</p>
          </>
        )}
      </div>
      <ul className={`grid gap-4 text-[0.9375rem] leading-snug text-soft flat:gap-2.5 ${PANEL}`}>
        <Fact icon={ListMusic}>
          Reconoce los instrumentos, el tempo, el tono y las partes. Después lo revisás vos.
        </Fact>
        <Fact icon={WifiOff}>
          Queda guardada solo en este equipo, y se toca sin internet. No se sube a ningún lado.
        </Fact>
        <Fact icon={Files}>
          Sirven WAV, AIFF, FLAC, MP3 y M4A. Con varios ZIP, carga una canción atrás de la otra.
        </Fact>
      </ul>
      <Button
        icon={CircleHelp}
        onClick={() => setHelp(true)}
        className="self-start min-h-12! text-base!"
      >
        De dónde sacar pistas
      </Button>
      {help && <Sources onClose={() => setHelp(false)} />}
    </Page>
  );
}

const Fact = ({ icon: Icon, children }: { icon: LucideIcon; children: string }) => (
  <li className="flex gap-3">
    <Icon aria-hidden className="size-5 shrink-0 text-ink" />
    {children}
  </li>
);

interface PickProps {
  id: string;
  icon: LucideIcon;
  main?: boolean;
  folder?: boolean;
  onPick: (chosen: Promise<readonly Chosen[]>) => void;
  children: string;
}

/** El botón del navegador para elegir archivos no se puede cambiar: se usa el suyo, con otra cara. */
const Pick = ({ id, icon: Icon, main, folder, onPick, children }: PickProps) => (
  <label
    htmlFor={id}
    className={`inline-flex min-h-14 cursor-pointer items-center justify-center gap-3 rounded-2xl px-6 py-3 text-lg leading-tight font-semibold tracking-tight transition active:scale-[0.98] has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-bright ${main ? "key-lit" : "key"}`}
  >
    <Icon aria-hidden className="size-6 shrink-0" />
    {children}
    <input
      id={id}
      type="file"
      multiple
      accept={folder ? undefined : ACCEPT}
      {...(folder && { webkitdirectory: "" })}
      onChange={({ currentTarget }) => {
        const picked = chosen(currentTarget.files);
        // Si no, elegir otra vez lo mismo no haría nada.
        currentTarget.value = "";
        if (picked.length > 0) onPick(Promise.resolve(picked));
      }}
      className="sr-only"
    />
  </label>
);

interface WorkingProps {
  at: number;
  of: number;
  now: LoadProgress;
  onCancel: () => void;
  back: ReactNode;
}

function Working({ at, of, now, onCancel, back }: WorkingProps) {
  const { title, step, tracks } = now;
  const done = tracks.reduce((sum, { part }) => sum + part, 0) / Math.max(1, tracks.length);
  const listening = step === "listening";
  const count = tracks.length === 1 ? "la pista" : `las ${tracks.length} pistas`;
  return (
    <Page back={back}>
      <div role="status">
        {of > 1 && <p className="mb-1 text-soft">{`Canción ${at + 1} de ${of}`}</p>}
        <Title>{title}</Title>
        <p className="mt-3 text-lg text-soft">
          {listening ? "Buscando el tempo, el tono y las partes" : `Preparando ${count}`}
        </p>
      </div>
      <div className="flex items-center gap-4">
        <span className="block h-2 flex-1 overflow-hidden rounded-full bg-white/10">
          <span
            className={`block size-full origin-left rounded-full bg-bright transition-transform duration-200 ${listening ? "motion-safe:animate-pulse" : ""}`}
            style={{ transform: `scaleX(${done})` }}
          />
        </span>
        <Button onClick={onCancel} className="min-h-11! px-5! py-2! text-base!">
          Cancelar
        </Button>
      </div>
      <ul className={`grid gap-x-8 gap-y-1 sm:grid-cols-2 ${PANEL}`}>
        {tracks.map((track, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: las pistas no cambian de lugar.
          <Track key={index} track={track} />
        ))}
      </ul>
      <p className="text-sm text-soft">Dejá la app a la vista hasta que termine.</p>
    </Page>
  );
}

function Track({ track: { name, part, left, outline } }: { track: TrackProgress }) {
  return (
    <li className="grid h-10 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-3 text-sm">
      <span className={`truncate ${part === 1 && !left ? "text-ink" : "text-soft"}`}>{name}</span>
      {left ? (
        <span data-tone="careful" className="truncate text-bright">
          {LEFT[left]}
        </span>
      ) : outline ? (
        <Outline outline={outline} />
      ) : (
        <span className="block h-1 overflow-hidden rounded-full bg-white/10">
          <span
            className="block size-full origin-left bg-bright transition-transform duration-200"
            style={{ transform: `scaleX(${part})` }}
          />
        </span>
      )}
    </li>
  );
}

/** Lo que tiene grabado, apenas está lista: así se ve qué instrumento entra dónde. */
function Outline({ outline }: { outline: Uint8Array }) {
  const [values] = useState(() => {
    const loudest = unpack(outline.reduce((max, one) => Math.max(max, one), 1));
    return Array.from(outline, (byte) => 100 * Math.min(1, unpack(byte) / loudest) ** 0.7);
  });
  return <Wave values={values} bar={1.5} gap={1.5} className="h-7 text-bright/70" />;
}

interface ResultsProps {
  outcomes: readonly Outcome[];
  refused: readonly Refused[];
  again: () => void;
  back: ReactNode;
  /** La dirección del repertorio en el que quedaron. */
  setlist: string;
  /** Dónde se revisa cada una. */
  review: (song: string) => string;
}

function Results({ outcomes, refused, again, back, setlist, review }: ResultsProps) {
  const ready = outcomes.filter(({ song }) => song);
  const failed = outcomes.filter(({ song }) => !song);
  const title =
    ready.length === 0
      ? "No se pudo cargar"
      : ready.length === 1
        ? "Se cargó una canción"
        : `Se cargaron ${ready.length} canciones`;
  return (
    <Page tone={ready.length === 0 ? "no" : undefined} back={back}>
      <Title arrived>{title}</Title>
      {ready.length > 0 && (
        <ul className="grid gap-2.5">
          {ready.map(({ title, song }) => (
            <li key={song?.id}>
              <a
                href={review(song?.id ?? "")}
                className="key flex items-center gap-4 rounded-2xl p-4 text-lg leading-tight font-semibold tracking-tight"
              >
                <span className="min-w-0 flex-1">
                  {title}
                  <span className="mt-1 block text-[0.9375rem] font-normal tracking-normal text-soft">
                    {setlist ? "Ya está en el repertorio. Revisala" : "Revisar y tocar"}
                  </span>
                </span>
                <ArrowRight aria-hidden className="size-5 shrink-0 text-soft" />
              </a>
            </li>
          ))}
        </ul>
      )}
      {failed.length + refused.length > 0 && (
        <ul data-tone="no" className={`grid gap-5 ${PANEL}`}>
          {failed.map(({ title, problem }) => (
            <Trouble key={`${title} ${problem}`} name={title}>
              {problem}
            </Trouble>
          ))}
          {refused.map(({ name, problem }) => (
            <Trouble key={`${name} ${problem}`} name={name}>
              {REFUSED[problem]}
            </Trouble>
          ))}
        </ul>
      )}
      <Button main={ready.length === 0} icon={Plus} onClick={again} className="self-start">
        {ready.length === 0 ? "Elegir otra vez" : "Cargar otra"}
      </Button>
    </Page>
  );
}

const Trouble = ({ name, children }: { name: string; children: ReactNode }) => (
  <li className="flex gap-3">
    <CircleX aria-hidden className="mt-0.5 size-6 shrink-0 text-bright" />
    <div className="min-w-0">
      {name && <p className="font-semibold wrap-anywhere">{name}</p>}
      <p className="text-soft">{children}</p>
    </div>
  </li>
);

const Sources = ({ onClose }: { onClose: () => void }) => (
  <Sheet
    title="De dónde sacar pistas"
    detail="Se llaman «multitracks» o «secuencias»: la canción con cada instrumento en su propio archivo."
    onClose={onClose}
  >
    {() => (
      <div className="space-y-6 leading-snug">
        <Source title="Comprarlas sueltas">
          MultiTracks.com (Secuencias en español) y Loop Community venden canciones sueltas. Se paga
          una vez. Antes de comprar, fijate que dejen descargar los archivos y no solo escucharlos
          en su app.
        </Source>
        <Source title="Productores de su país">
          Hay quienes las graban y las venden en su página o por redes. Preguntales si tienen
          permiso para vender esa canción.
        </Source>
        <Source title="Grabarlas ustedes">
          Sirve lo que sale de cualquier programa de grabación: un archivo por instrumento, todos
          desde el mismo comienzo. Si se puede, que uno sea el click.
        </Source>
        <Source title="Con la canción entera">
          También se puede cargar una sola pista. Suena completa, con el click, las partes y la
          letra, pero sin poder sacar instrumentos.
        </Source>
        <p className="text-sm text-soft">
          Las canciones son de quien las hizo. Tener las pistas no siempre da permiso para tocarlas
          en público o transmitirlas: consultalo donde las consigan.
        </p>
      </div>
    )}
  </Sheet>
);

const Source = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h3 className="font-semibold">{title}</h3>
    <p className="mt-1 text-soft">{children}</p>
  </section>
);
