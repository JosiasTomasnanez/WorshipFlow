import { ArrowDownToLine, ArrowUpFromLine, RefreshCw } from "lucide-react";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import { type Address, keepAddress } from "../band/address";
import { JoinForm } from "../band/join-form";
import { type Leader, leader } from "../band/leader";
import { dial, useNear } from "../band/seek";
import { AppDoor } from "../band/share-panel";
import type { Distant } from "../load/batches";
import { Loading } from "../load/load-screen";
import { UNPASSED } from "../load/reasons";
import { useLoader } from "../load/use-loader";
import { dayOf, headline, type Setlist } from "../song/setlist";
import { setlists } from "../song/setlists";
import { useQuiet } from "../split/use-quiet";
import { BackLink } from "../ui/back-link";
import { Button } from "../ui/button";
import { CheckRow } from "../ui/check-row";
import { PANEL, Page, Title } from "../ui/page";
import { sizeText } from "../ui/size-text";
import { useWakeLock } from "../ui/use-wake-lock";
import { Borrower, PassError, type PassProblem } from "./borrower";
import { Lender, type Taker } from "./lender";
import { copyPiece, packedVoice, plainName } from "./make-copy";
import {
  type Offer,
  type OfferedSetlist,
  type OfferedSong,
  offerHere,
  setlistsFor,
  songsFor,
  type Take,
  takes,
  type Wanted,
} from "./pass";

/** Pasar canciones de un equipo a otro por el wifi, sin archivos y sin internet. */
export function PassScreen() {
  const [doing, setDoing] = useState<"lend" | "borrow" | null>(null);
  const [borrower, setBorrower] = useState<Borrower | null>(null);
  useEffect(() => () => borrower?.close(), [borrower]);
  useNear(borrower !== null);
  const [problem, setProblem] = useState<PassProblem | null>(null);
  if (!leader) return <Elsewhere />;
  const start = () => {
    setBorrower(null);
    setDoing(null);
  };
  const back = <Return onClick={start} />;
  if (doing === "lend") return <Lending leader={leader} back={back} />;
  if (doing === "borrow" && borrower) {
    return (
      <Borrowing
        borrower={borrower}
        back={back}
        onRefused={(problem) => {
          setProblem(problem);
          start();
        }}
      />
    );
  }
  const enter = (address: Address) => {
    keepAddress(address);
    setProblem(null);
    setBorrower(new Borrower(() => dial(address.host, address.code)));
    setDoing("borrow");
  };
  return (
    <Page>
      <Title>Pasar canciones por el wifi</Title>
      <p className="-mt-2 max-w-prose text-lg text-soft text-pretty flat:mt-0 flat:text-base">
        De un equipo a otro, con su letra, su orden y su mezcla. Sin internet y sin archivos:
        alcanza con que los dos estén en el mismo wifi y tengan abierta esta pantalla.
      </p>
      <div className="grid gap-5 sm:grid-cols-2 sm:items-start">
        <section aria-label="Dar" className={PANEL}>
          <Heading>1. En el equipo que las tiene</Heading>
          <p className="mt-2 text-soft text-pretty">
            Muestra un código, para escribirlo o escanearlo en el otro.
          </p>
          <Button icon={ArrowUpFromLine} onClick={() => setDoing("lend")} className="mt-4 w-full">
            Dar las de este equipo
          </Button>
        </section>
        <section aria-label="Traer" className={PANEL}>
          <Heading>2. En el equipo que las quiere</Heading>
          <div className="mt-4">
            <JoinForm
              icon={ArrowDownToLine}
              problem={problem ? UNPASSED[problem] : ""}
              onEnter={enter}
            >
              Ver qué tiene el otro
            </JoinForm>
          </div>
        </section>
      </div>
    </Page>
  );
}

const Heading = ({ children }: { children: ReactNode }) => (
  <h2 className="text-xl leading-tight font-bold tracking-tight">{children}</h2>
);

const Elsewhere = () => (
  <Page>
    <Title>Pasar canciones por el wifi</Title>
    <p className="max-w-prose text-lg text-soft text-pretty">
      Se puede entre dos equipos con la app de Android o con el programa para la compu. Desde un
      navegador o un iPhone, abrí la canción para ajustarla y tocá «Llevarla a otro equipo».
    </p>
  </Page>
);

/** Vuelve a la pantalla de antes, que es esta misma. */
const Return = ({ onClick }: { onClick: () => void }) => (
  <BackLink href="#pasar" onClick={onClick}>
    Pasar canciones por el wifi
  </BackLink>
);

const make = async ({ song, setlists: ids, voice }: Take, made: Date, onProgress: Progress) => {
  const lists = (await setlists.all()).filter(({ id }) => ids.includes(id));
  return copyPiece(
    "Por el wifi",
    {
      songs: song === null ? [] : [song],
      setlists: lists,
      voice: voice ? await packedVoice() : undefined,
    },
    made,
    { onProgress },
  );
};
type Progress = (part: number) => void;

interface LendingProps {
  leader: Leader;
  back: ReactNode;
}

function Lending({ leader, back }: LendingProps) {
  const [lender] = useState(() => {
    const now = new Date();
    return new Lender(offerHere, (take, onProgress) => make(take, now, onProgress));
  });
  useEffect(() => {
    leader.lend(lender);
    return () => leader.lend(null);
  }, [leader, lender]);
  useWakeLock(true);
  useQuiet();
  const takers = useSyncExternalStore(lender.subscribe, lender.takers);
  return (
    <Page back={back}>
      <Title>Dar las de este equipo</Title>
      <AppDoor leader={leader} />
      <section role="status" aria-label="Cómo va" className={`grid gap-3 ${PANEL}`}>
        {takers.length === 0 ? (
          <p className="text-soft">Esperando al otro equipo. Dejá abierta esta pantalla.</p>
        ) : (
          takers.map((taker) => <Going key={taker.id} {...taker} />)
        )}
      </section>
    </Page>
  );
}

function Going({ title, part, done }: Taker) {
  return (
    <div className="grid gap-2">
      <p className="text-lg leading-snug font-semibold text-pretty">
        {title
          ? `Pasando «${title}», ${Math.floor(part * 100)} %`
          : done.length > 0
            ? "Llegó todo lo que pidió"
            : "Se conectó un equipo, y está eligiendo"}
      </p>
      {title && (
        <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-white/10">
          <span
            className="block h-full origin-left bg-bright"
            style={{ transform: `scaleX(${part})` }}
          />
        </span>
      )}
      {done.length > 0 && (
        <p className="text-soft text-pretty">{`Ya tiene ${LIST.format(done)}.`}</p>
      )}
    </div>
  );
}

const LIST = new Intl.ListFormat("es");

interface BorrowingProps {
  borrower: Borrower;
  back: ReactNode;
  /** No se pudo entrar: hay que corregir la dirección o el código. */
  onRefused: (problem: PassProblem) => void;
}

function Borrowing({ borrower, back, onRefused }: BorrowingProps) {
  const loader = useLoader("");
  if (loader.state.step !== "choose") {
    return <Loading loader={loader} setlist="" back={back} from="wifi" />;
  }
  const bring = (chosen: ReturnType<typeof takes>) =>
    loader.startFromAfar(
      chosen.map(({ title, size, ...take }): Distant => {
        const name = `${plainName(title, "Canción")}.zip`;
        return {
          ...{ name, title, size, replace: true },
          bring: (options) => borrower.bring(take, name, options),
          onLoaded() {},
        };
      }),
    );
  return <Contents borrower={borrower} back={back} onBring={bring} onRefused={onRefused} />;
}

type Seen =
  | { step: "looking" }
  | { step: "failed"; problem: PassProblem }
  | { step: "seen"; theirs: Offer; here: Offer };

interface ContentsProps extends BorrowingProps {
  onBring: (chosen: ReturnType<typeof takes>) => void;
}

/** Lo que tiene el otro equipo y acá falta. */
function Contents({ borrower, back, onBring, onRefused }: ContentsProps) {
  const [turn, setTurn] = useState(0);
  const [seen, setSeen] = useState<Seen>({ step: "looking" });
  // biome-ignore lint/correctness/useExhaustiveDependencies: con otro turno se mira de nuevo.
  useEffect(() => {
    const leaving = new AbortController();
    const { signal } = leaving;
    setSeen({ step: "looking" });
    Promise.all([borrower.look(signal), offerHere()]).then(
      ([theirs, here]) => signal.aborted || setSeen({ step: "seen", theirs, here }),
      (error) => {
        if (signal.aborted) return;
        const problem = error instanceof PassError ? error.problem : "cut";
        if (problem === "code") onRefused(problem);
        else setSeen({ step: "failed", problem });
      },
    );
    return () => leaving.abort();
  }, [borrower, turn]);
  if (seen.step === "seen") {
    return <Choosing {...seen} back={back} onBring={onBring} onAgain={() => setTurn(turn + 1)} />;
  }
  return (
    <Page back={back}>
      <Title>Traer de otro equipo</Title>
      {seen.step === "looking" ? (
        <p role="status" className="text-lg text-soft">
          Mirando qué tiene el otro equipo
        </p>
      ) : (
        <section role="alert" data-tone="no" className={`grid gap-4 ${PANEL}`}>
          <p className="text-lg text-bright text-pretty">{UNPASSED[seen.problem]}</p>
          <Button icon={RefreshCw} onClick={() => setTurn(turn + 1)} className="justify-self-start">
            Probar de nuevo
          </Button>
        </section>
      )}
    </Page>
  );
}

interface ChoosingProps {
  theirs: Offer;
  here: Offer;
  back: ReactNode;
  onBring: (chosen: ReturnType<typeof takes>) => void;
  onAgain: () => void;
}

/** Hay una sola, así que no tiene nombre interno. */
const VOICE = "la voz";
const isNew = ({ standing }: Wanted<object>) => standing === "new";

function Choosing({ theirs, here, back, onBring, onAgain }: ChoosingProps) {
  const [now] = useState(() => new Date());
  /** Lo que cambiaron respecto de lo que se propone: traer lo que falta, y no tocar lo que ya hay. */
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set());
  const [every, setEvery] = useState(false);
  const isOn = (key: string, fresh: boolean) => (every || fresh) !== turned.has(key);
  const lists = setlistsFor(theirs, here, dayOf(now));
  const chosenLists = lists.filter((one) => isOn(one.id, isNew(one)));
  const songs = songsFor(theirs, here, chosenLists);
  const known = new Set(here.songs.map(({ id }) => id));
  const asked = new Set(chosenLists.flatMap(({ songs }) => songs.map(({ id }) => id)));
  // Una que ya está y es la misma, salvo el orden en que va en ese repertorio, no se pierde nada por traerla.
  const isSame = ({ id, mark }: OfferedSong) =>
    here.songs.find((one) => one.id === id)?.mark === mark;
  const songOn = (one: Wanted<OfferedSong>) =>
    isOn(one.id, isNew(one) || (asked.has(one.id) && isSame(one)));
  const chosen = songs.filter(songOn);
  const newVoice = theirs.voice !== "" && theirs.voice !== here.voice;
  const voiceOn = newVoice && isOn(VOICE, here.voice === "");
  const bringing = takes(chosen, chosenLists, voiceOn);
  const weight = chosen.reduce((sum, { size }) => sum + size, 0);
  const count = lists.length + songs.length + (newVoice ? 1 : 0);
  const changed =
    lists.some((one) => !isNew(one)) ||
    songs.some((one) => !isNew(one) && !isSame(one)) ||
    (newVoice && here.voice !== "");
  const all = chosen.length + chosenLists.length + (voiceOn ? 1 : 0) === count;
  const toggle = (key: string) => {
    const next = new Set(turned);
    if (!next.delete(key)) next.add(key);
    setTurned(next);
  };
  return (
    <Page back={back}>
      <Title>Traer de otro equipo</Title>
      <p role="status" className="-mt-2 text-lg text-soft text-pretty">
        {summary(
          theirs.songs.length,
          theirs.songs.filter(({ id }) => !known.has(id)).length,
          count,
        )}
      </p>
      {count === 0 ? (
        <Button icon={RefreshCw} onClick={onAgain} className="self-start">
          Mirar de nuevo
        </Button>
      ) : (
        <>
          <div className="grid gap-3 sm:justify-items-start">
            <Button
              main
              icon={ArrowDownToLine}
              disabled={bringing.length === 0}
              onClick={() => onBring(bringing)}
            >
              {bringText(chosen.length, chosenLists.length, voiceOn, weight)}
            </Button>
            {changed && (
              <p className="max-w-prose text-[0.9375rem] leading-snug text-soft text-pretty">
                Lo que está en los dos equipos pero es distinto no va marcado. Si lo traés,
                reemplaza a lo de acá.
              </p>
            )}
            {changed && !all && (
              <Button
                onClick={() => {
                  setEvery(true);
                  setTurned(new Set());
                }}
                className="min-h-12! text-base!"
              >
                Marcar todo, y dejar igual que el otro
              </Button>
            )}
          </div>
          {(lists.length > 0 || newVoice) && (
            <Group name="Repertorios y voz guía" only={lists.length === 0 ? "Voz guía" : ""}>
              {lists.map((one) => (
                <CheckRow
                  key={one.id}
                  title={titleOf(one, now)}
                  detail={detailOf(one, countText(one.songs.length))}
                  on={isOn(one.id, isNew(one))}
                  onToggle={() => toggle(one.id)}
                />
              ))}
              {newVoice && (
                <CheckRow
                  title="La voz guía que grabaron"
                  detail={here.voice ? CHANGED : "Acá no hay ninguna grabada"}
                  on={voiceOn}
                  onToggle={() => toggle(VOICE)}
                />
              )}
            </Group>
          )}
          {songs.length > 0 && (
            <Group name="Canciones">
              {songs.map((one) => (
                <CheckRow
                  key={one.id}
                  title={one.title}
                  detail={
                    isSame(one)
                      ? `Con el orden de ese repertorio · ${sizeText(one.size)}`
                      : detailOf(one, [one.credits, sizeText(one.size)].filter(Boolean).join(" · "))
                  }
                  on={songOn(one)}
                  onToggle={() => toggle(one.id)}
                />
              ))}
            </Group>
          )}
        </>
      )}
    </Page>
  );
}

const CHANGED = "Acá es distinta: la reemplaza";
const detailOf = (one: Wanted<object>, detail: string) =>
  isNew(one) ? detail : [CHANGED, detail].join(" · ");
const countText = (songs: number) => (songs === 1 ? "1 canción" : `${songs} canciones`);

const titleOf = ({ name, date }: OfferedSetlist, now: Date) => {
  const { title, detail } = headline({ name, date } as Setlist, now);
  return [title, detail].filter(Boolean).join(", ");
};

interface GroupProps {
  name: string;
  /** Cómo se llama si hay solo de una clase. */
  only?: string;
  children: ReactNode;
}

const Group = ({ name, only, children }: GroupProps) => (
  <section aria-label={only || name} className="grid gap-2.5">
    <h2 className="text-[0.9375rem] text-soft">{only || name}</h2>
    <ul className="grid gap-2.5 sm:grid-cols-2">{children}</ul>
  </section>
);

function summary(all: number, fresh: number, count: number): string {
  if (count === 0) return "Los dos equipos tienen lo mismo.";
  if (all === 0) return "El otro equipo no tiene canciones cargadas.";
  const total = all === 1 ? "Allá hay una canción" : `Allá hay ${all} canciones`;
  if (fresh === 0) return `${total}, y acá no falta ninguna. Lo que cambió es esto:`;
  if (fresh === all)
    return `${total}, y acá no está ${all === 1 ? "" : "ninguna"}`.trimEnd().concat(".");
  return `${total}. Acá ${fresh === 1 ? "falta una" : `faltan ${fresh}`}.`;
}

function bringText(songs: number, lists: number, voice: boolean, bytes: number): string {
  const parts = [
    ...(songs > 0 ? [songs === 1 ? "una canción" : `${songs} canciones`] : []),
    ...(lists > 0 ? [lists === 1 ? "un repertorio" : `${lists} repertorios`] : []),
    ...(voice ? ["la voz guía"] : []),
  ];
  if (parts.length === 0) return "Elegí qué traer";
  const text = `Traer ${LIST.format(parts)}`;
  return bytes > 0 ? `${text}, ${sizeText(bytes)}` : text;
}
