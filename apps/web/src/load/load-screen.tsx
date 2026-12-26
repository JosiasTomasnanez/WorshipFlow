import {
  ArrowRight,
  CircleHelp,
  CircleX,
  CloudDownload,
  Combine,
  Download,
  FileMusic,
  Files,
  FolderOpen,
  Guitar,
  ListChecks,
  ListMusic,
  type LucideIcon,
  Mic,
  Plus,
  Scissors,
  Smartphone,
  Wifi,
  WifiOff,
} from "lucide-react";
import { type DragEvent, type ReactNode, useEffect, useId, useState } from "react";
import { leader } from "../band/leader";
import { canJoin, NEW as NEW_MEDLEY } from "../medley/draft";
import { NEW } from "../score/draft";
import type { Recording } from "../song/recording";
import { headline, type Setlist } from "../song/setlist";
import { useSongs } from "../song/use-saved";
import { BackLink } from "../ui/back-link";
import { Button } from "../ui/button";
import { PANEL, Page, Title } from "../ui/page";
import { Sheet } from "../ui/sheet";
import { useStayPut } from "../ui/use-stay-put";
import { useWakeLock } from "../ui/use-wake-lock";
import { type Chosen, dropped, type Refused } from "./collect";
import { REFUSED } from "./reasons";
import { forgetReceived, handReceived, useReceived } from "./received";
import { isBusy, type Loader, type Outcome, useLoader } from "./use-loader";
import { Working } from "./working";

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
  const loader = useLoader(id);
  const setlist = id && `#repertorio/${id}`;
  const back = setlist ? <BackLink href={setlist}>Repertorio</BackLink> : undefined;
  if (loader.state.step === "choose") {
    const then = setlist.replace("#", "/");
    return (
      <Choose
        onChoose={loader.start}
        score={`#armar/${NEW}${then}`}
        medley={`#medley/${NEW_MEDLEY}${then}`}
        drive={`#carpeta${id && `/${id}`}`}
        back={back}
      />
    );
  }
  return <Loading loader={loader} setlist={setlist} back={back} />;
}

interface LoadingProps {
  loader: ReturnType<typeof useLoader>;
  /** La dirección del repertorio en el que van, si es para uno. */
  setlist: string;
  back: ReactNode;
  /** De dónde vienen, si no son archivos de este equipo: cuando termina, se vuelve ahí. */
  from?: Afar | undefined;
}

type Afar = "drive" | "wifi";
const AFAR = {
  drive: { bringing: "Bajándola de la carpeta", again: "Volver a la carpeta", icon: FolderOpen },
  wifi: { bringing: "Trayéndola del otro equipo", again: "Volver a la lista", icon: ListChecks },
};

/** Desde que eligieron hasta que está todo cargado. */
export function Loading({ loader, setlist, back, from }: LoadingProps) {
  const { state, cancel, again } = loader;
  const busy = isBusy(state);
  useWakeLock(busy);
  const { leave } = useStayPut(busy);
  /** Se la revisa, y de ahí se vuelve al repertorio. */
  const review = (song: string) => `#ajustar/${song}${setlist.replace("#", "/")}`;

  const ready = state.step === "done" ? straightTo(state, review) : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: se sale una sola vez, cuando está lista.
  useEffect(() => {
    if (ready) leave(ready);
  }, [ready]);

  if (state.step === "choose") return null;
  if (state.step === "bringing") {
    const { name, at, of, part } = state;
    return (
      <Working
        above={of > 1 ? `Canción ${at + 1} de ${of}` : undefined}
        title={name}
        doing={AFAR[from ?? "drive"].bringing}
        tracks={[]}
        part={part}
        onCancel={cancel}
        back={back}
      />
    );
  }
  if (state.step === "opening") {
    const { name, at = 0, of = 1 } = state;
    if (name && of > 1) {
      return (
        <Working
          above={`Canción ${at + 1} de ${of}`}
          title={name}
          doing="Abriendo el ZIP. Si está en la nube, primero se baja."
          tracks={[]}
          thinking
          onCancel={cancel}
          back={back}
        />
      );
    }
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
  if (state.step === "asking") return <Clash {...state} back={back} onCancel={cancel} />;
  if (state.step === "loading") {
    const { at, of, now } = state;
    const thinking = now.step === "listening";
    const count = now.tracks.length === 1 ? "la pista" : `las ${now.tracks.length} pistas`;
    const doing = {
      tracks: `Preparando ${count}`,
      copying: `Copiando ${count}`,
      listening: "Buscando el tempo, el tono y las partes",
      naming: "Escuchando cómo llama la voz guía a cada parte",
    };
    return (
      <Working
        above={of > 1 ? `Canción ${at + 1} de ${of}` : undefined}
        title={now.title}
        doing={doing[now.step]}
        tracks={now.tracks}
        thinking={thinking}
        {...(now.part !== undefined && { part: now.part })}
        onCancel={cancel}
        back={back}
      />
    );
  }
  if (ready) return null;
  return (
    <Results {...state} again={again} from={from} back={back} setlist={setlist} review={review} />
  );
}

/**
 * Lo más común: una sola canción o un solo repertorio, sin nada que contar. Se va derecho ahí. `null` es que hay
 * algo para leer antes.
 */
function straightTo(
  { outcomes, refused, setlists, voice, already, unfinished }: Extract<Loader, { step: "done" }>,
  review: (song: string) => string,
): string | null {
  if (refused.length + already.length + unfinished > 0) return null;
  if (outcomes.some(({ song }) => !song)) return null;
  if (voice) return outcomes.length + setlists.length === 0 ? "#voz" : null;
  const [setlist] = setlists;
  if (setlist) return isWide(outcomes, setlists) ? null : `#repertorio/${setlist.id}`;
  const [only] = outcomes;
  return only?.song && outcomes.length === 1 ? review(only.song.id) : null;
}

/** Vino una copia de todo, o casi: es mucho para mostrarlo de a uno. */
function isWide(outcomes: readonly Outcome[], setlists: readonly Setlist[]): boolean {
  const [setlist, another] = setlists;
  if (!setlist || another) return another !== undefined;
  const listed = new Set(setlist.entries.map((entry) => ("song" in entry ? entry.song : "")));
  return outcomes.some(({ song }) => song && !listed.has(song.id));
}

interface ClashProps {
  names: readonly string[];
  answer: (replace: boolean) => void;
  onCancel: () => void;
  back: ReactNode;
}

/** Lo que trajeron de otro equipo acá ya está, y le cambiaron algo de un lado o del otro. */
function Clash({ names, answer, onCancel, back }: ClashProps) {
  const [name] = names;
  const one = names.length === 1;
  return (
    <Page back={back}>
      <Title arrived>
        {one ? `«${name}» ya está en este equipo` : "Algunas ya están en este equipo"}
      </Title>
      <p className="-mt-2 max-w-prose text-lg text-soft">
        {one
          ? "Pero no es igual a la que trajiste. ¿Con cuál te quedás?"
          : "Pero no son iguales a las que trajiste. ¿Con cuáles te quedás?"}
      </p>
      {!one && (
        <ul className={`grid gap-2 text-lg ${PANEL}`}>
          {names.map((name, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: dos pueden llamarse igual, y la lista no cambia.
            <li key={index} className="wrap-anywhere">
              {name}
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-3 sm:max-w-md">
        <Button main onClick={() => answer(true)}>
          {one ? "Con la que traje" : "Con las que traje"}
        </Button>
        <Button onClick={() => answer(false)}>
          {one ? "Con la de este equipo" : "Con las de este equipo"}
        </Button>
        <Button onClick={onCancel} className="min-h-12! text-base!">
          Cancelar
        </Button>
      </div>
    </Page>
  );
}

interface ChooseProps {
  onChoose: (chosen: Promise<readonly Chosen[]>) => void;
  /** Dónde se arma una sin tener las pistas. */
  score: string;
  /** Dónde se unen las que ya están. */
  medley: string;
  /** Dónde se las trae de una carpeta compartida. */
  drive: string;
  back: ReactNode;
}

function Choose({ onChoose, score, medley, drive, back }: ChooseProps) {
  const canJoinSome = (useSongs() ?? []).filter(canJoin).length > 1;
  const [help, setHelp] = useState(false);
  const [over, setOver] = useState(false);
  const received = useReceived();
  const arrived = useId();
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
      {received.length > 0 && (
        <section
          data-tone="ready"
          className={`grid gap-4 sm:grid-cols-[1fr_auto] sm:items-center ${PANEL}`}
        >
          <div className="min-w-0">
            <h2 className="text-xl leading-tight font-semibold tracking-tight">
              {received.length === 1 ? "Llegó un archivo" : `Llegaron ${received.length} archivos`}
            </h2>
            <ul className="mt-1.5 text-[0.9375rem] leading-snug text-soft">
              {received.map((name, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: dos pueden llamarse igual, y la lista no cambia.
                <li key={index} className="wrap-anywhere">
                  {name}
                </li>
              ))}
            </ul>
          </div>
          <Pick
            id={arrived}
            icon={Download}
            main
            onAsk={handReceived}
            onPick={(files) => {
              forgetReceived();
              onChoose(files);
            }}
          >
            Cargar
          </Pick>
        </section>
      )}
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
        <Pick id={files} icon={Files} main={received.length === 0} onPick={onChoose}>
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
        <a
          href={drive}
          className="key inline-flex min-h-14 items-center justify-center gap-3 rounded-2xl px-6 py-3 text-lg leading-tight font-semibold tracking-tight transition active:scale-[0.98]"
        >
          <CloudDownload aria-hidden className="size-6 shrink-0" />
          De una carpeta de Drive
        </a>
        {leader && (
          <a
            href="#pasar"
            className="key inline-flex min-h-14 items-center justify-center gap-3 rounded-2xl px-6 py-3 text-lg leading-tight font-semibold tracking-tight transition active:scale-[0.98]"
          >
            <Wifi aria-hidden className="size-6 shrink-0" />
            De otro equipo por el wifi
          </a>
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
          Podés elegir muchos ZIP juntos. Los carga de a uno, y saltea los que ya tenés.
        </Fact>
        <Fact icon={FileMusic}>Las pistas pueden ser WAV, AIFF, FLAC, MP3 o M4A.</Fact>
        <Fact icon={Scissors}>
          Si tenés la canción entera, en un solo archivo, también sirve: después la app la separa en
          voz, batería, bajo y lo demás.
        </Fact>
        <Fact icon={Smartphone}>
          Para traer una de otro equipo en un archivo, allá entrá a ajustarla y tocá «Llevarla a
          otro equipo».
        </Fact>
      </ul>
      <Other
        tone="interlude"
        title="¿No tenés las pistas?"
        detail="Pegá la letra con sus acordes, y la toca la banda de la app: batería, bajo, guitarras, piano y cuerdas."
        icon={Guitar}
        to={score}
      >
        Armarla con los acordes
      </Other>
      {canJoinSome && (
        <Other
          tone="bridge"
          title="¿Querés unir canciones?"
          detail="Un medley: partes de dos o más de las que ya tenés, una atrás de la otra, en una sola canción."
          icon={Combine}
          to={medley}
        >
          Armar un medley
        </Other>
      )}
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

interface OtherProps {
  tone: string;
  title: string;
  detail: string;
  icon: LucideIcon;
  to: string;
  children: string;
}

/** Otra manera de tener una canción, sin cargar pistas. */
const Other = ({ tone, title, detail, icon: Icon, to, children }: OtherProps) => (
  <section
    data-tone={tone}
    className={`grid gap-4 sm:grid-cols-[1fr_auto] sm:items-center ${PANEL}`}
  >
    <div>
      <h2 className="text-xl leading-tight font-semibold tracking-tight">{title}</h2>
      <p className="mt-1.5 text-[0.9375rem] leading-snug text-soft">{detail}</p>
    </div>
    <a
      href={to}
      className="key inline-flex min-h-14 items-center justify-center gap-3 rounded-2xl px-6 py-3 text-lg leading-tight font-semibold tracking-tight transition active:scale-[0.98]"
    >
      <Icon aria-hidden className="size-6 shrink-0 text-bright" />
      {children}
    </a>
  </section>
);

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
  /** Justo antes de que el navegador pida elegir. */
  onAsk?: () => void;
  onPick: (chosen: Promise<readonly Chosen[]>) => void;
  children: string;
}

/** El botón del navegador para elegir archivos no se puede cambiar: se usa el suyo, con otra cara. */
const Pick = ({ id, icon: Icon, main, folder, onAsk, onPick, children }: PickProps) => (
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
      onClick={onAsk}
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

interface ResultsProps {
  outcomes: readonly Outcome[];
  refused: readonly Refused[];
  /** Los que vinieron de otro equipo. */
  setlists: readonly Setlist[];
  voice: boolean;
  already: readonly Recording[];
  unfinished: number;
  again: () => void;
  from: Afar | undefined;
  back: ReactNode;
  /** La dirección del repertorio en el que quedaron. */
  setlist: string;
  /** Dónde se revisa cada una. */
  review: (song: string) => string;
}

function Results(props: ResultsProps) {
  const { outcomes, refused, setlists, voice, already, unfinished } = props;
  const { again, from, back, setlist, review } = props;
  const [now] = useState(() => new Date());
  const ready = outcomes.filter(({ song }) => song);
  const failed = outcomes.filter(({ song }) => !song);
  const nothing = !voice && ready.length + setlists.length + already.length === 0;
  const wide = isWide(outcomes, setlists);
  const title = nothing
    ? "No se pudo cargar"
    : voice || setlists.length > 0
      ? "Ya está en este equipo"
      : ready.length === 0
        ? "No hay canciones nuevas"
        : ready.length === 1
          ? "Se cargó una canción"
          : `Se cargaron ${ready.length} canciones`;
  return (
    <Page tone={nothing ? "no" : undefined} back={back}>
      <Title arrived>{title}</Title>
      {wide && (
        <>
          <p className="-mt-2 text-lg text-soft">
            {`${LIST.format([
              ready.length === 1 ? "Una canción" : `${ready.length} canciones`,
              setlists.length === 1 ? "un repertorio" : `${setlists.length} repertorios`,
              ...(voice ? ["la voz guía"] : []),
            ])}.`}
          </p>
          <a
            href="#inicio"
            className="key-lit flex items-center gap-4 rounded-2xl p-4 text-lg leading-tight font-semibold tracking-tight sm:self-start sm:px-6"
          >
            <ListMusic aria-hidden className="size-6 shrink-0" />
            <span className="min-w-0 flex-1">Ver todo en el inicio</span>
            <ArrowRight aria-hidden className="size-5 shrink-0" />
          </a>
        </>
      )}
      {(wide ? [] : setlists).map((one) => (
        <a
          key={one.id}
          href={`#repertorio/${one.id}`}
          className="key-lit flex items-center gap-4 rounded-2xl p-4 text-lg leading-tight font-semibold tracking-tight"
        >
          <ListMusic aria-hidden className="size-6 shrink-0" />
          <span className="min-w-0 flex-1">{headline(one, now).title}</span>
          <ArrowRight aria-hidden className="size-5 shrink-0" />
        </a>
      ))}
      {voice && !wide && (
        <a
          href="#voz"
          className="key flex items-center gap-4 rounded-2xl p-4 text-lg leading-tight font-semibold tracking-tight"
        >
          <Mic aria-hidden className="size-6 shrink-0" />
          <span className="min-w-0 flex-1">Voz guía</span>
          <ArrowRight aria-hidden className="size-5 shrink-0 text-soft" />
        </a>
      )}
      {ready.length > 0 && !wide && (
        <ul className="grid gap-2.5">
          {ready.map(({ title, song, kept }) => (
            <li key={song?.id}>
              <a
                href={review(song?.id ?? "")}
                className="key flex items-center gap-4 rounded-2xl p-4 text-lg leading-tight font-semibold tracking-tight"
              >
                <span className="min-w-0 flex-1">
                  {title}
                  <span className="mt-1 block text-[0.9375rem] font-normal tracking-normal text-soft">
                    {setlist
                      ? "Ya está en el repertorio. Revisala"
                      : kept
                        ? "Ya estaba en este equipo"
                        : "Revisar y tocar"}
                  </span>
                </span>
                <ArrowRight aria-hidden className="size-5 shrink-0 text-soft" />
              </a>
            </li>
          ))}
        </ul>
      )}
      {already.length > 0 && (
        <p className="max-w-prose text-soft">
          {already.length === 1
            ? `«${already[0]?.title}» ya estaba en este equipo. Para volver a cargarla, elegí solo su ZIP.`
            : `Otras ${already.length} ya estaban en este equipo. Para volver a cargar una, elegí solo su ZIP.`}
        </p>
      )}
      {failed.length + refused.length + unfinished > 0 && (
        <ul data-tone="no" className={`grid gap-5 ${PANEL}`}>
          {failed.map(({ title, problem }) => (
            <Trouble key={`${title} ${problem}`} name={title}>
              {problem}
            </Trouble>
          ))}
          {grouped(refused).map(({ names, problem }) => (
            <Trouble key={`${names[0]} ${problem}`} name={LIST.format(names)}>
              {REFUSED[problem]}
            </Trouble>
          ))}
          {unfinished > 0 && (
            <Trouble
              name={
                from === "wifi"
                  ? unfinished === 1
                    ? "Quedó una sin traer"
                    : `Quedaron ${unfinished} sin traer`
                  : unfinished === 1
                    ? "Quedó un ZIP sin cargar"
                    : `Quedaron ${unfinished} ZIP sin cargar`
              }
            >
              {from === "wifi"
                ? "Hacé lugar y volvé a la lista: las que ya llegaron no se repiten."
                : "Hacé lugar y elegí los mismos otra vez: los que ya están no se repiten."}
            </Trouble>
          )}
        </ul>
      )}
      <Button
        main={nothing}
        icon={from ? AFAR[from].icon : Plus}
        onClick={again}
        className="self-start"
      >
        {from ? AFAR[from].again : nothing ? "Elegir otra vez" : "Cargar otra"}
      </Button>
    </Page>
  );
}

const LIST = new Intl.ListFormat("es");

/** Sin internet falla toda la carpeta por lo mismo: se dice una sola vez. */
function grouped(refused: readonly Refused[]) {
  const groups = new Map<Refused["problem"], string[]>();
  for (const { name, problem } of refused) {
    groups.set(problem, [...(groups.get(problem) ?? []), name]);
  }
  return [...groups].flatMap(([problem, names]) =>
    names.length > 3 ? [{ problem, names }] : names.map((name) => ({ problem, names: [name] })),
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
        <Source title="Armarlas con los acordes">
          Con la letra y sus acordes, la app toca la canción con una banda propia. No suena como la
          original, pero no cuesta nada y sirve para cualquiera.
        </Source>
        <Source title="Las que regalan">
          Las tiendas suelen regalar alguna canción para que las prueben, y hay artistas que dejan
          las pistas de un tema en su página. A veces es por pocos días: conviene mirar cada tanto.
        </Source>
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
          Cargala igual que las demás, y al revisarla tocá «Separar los instrumentos». Queda en voz,
          batería, bajo y lo demás. No suena como las pistas de estudio, pero sirve para acompañar.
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
