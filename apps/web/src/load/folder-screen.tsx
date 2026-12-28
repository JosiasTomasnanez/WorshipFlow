import { CircleHelp, CloudDownload, Link2, RefreshCw, Send, Unlink } from "lucide-react";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { BackLink } from "../ui/back-link";
import { Button } from "../ui/button";
import { CheckRow } from "../ui/check-row";
import { isApple } from "../ui/device";
import { PANEL, Page, Title } from "../ui/page";
import { shareText } from "../ui/share";
import { Sheet } from "../ui/sheet";
import { ON_DESK, shell } from "../ui/shell";
import { sizeText } from "../ui/size-text";
import type { Chosen } from "./collect";
import { told } from "./compose";
import {
  DriveError,
  type DriveFile,
  type Folder,
  invitation,
  isKey,
  look,
  OWN_KEY,
  readInvitation,
  readPasted,
  savedFolder,
  saveFolder,
} from "./drive";
import { Loading } from "./load-screen";
import { Pick } from "./pick";
import { UNREACHED } from "./reasons";
import { distant, forgetNews, useInside } from "./use-folder";
import { useLoader } from "./use-loader";

/** La app de Android y la de la compu no tienen una dirección que sirva en otro equipo: allá se pega. */
const PASTED = shell !== null || ON_DESK;

/** Las canciones que están en una carpeta de Drive, para todos los equipos. `id` es el repertorio en el que van. */
export function FolderScreen({ id }: { id: string }) {
  const [folder, setFolder] = useState(savedFolder);
  const [connecting, setConnecting] = useState(false);
  const loader = useLoader(id);
  const setlist = id && `#repertorio/${id}`;
  const back = <BackLink href={`#cargar${id && `/${id}`}`}>Cargar una canción</BackLink>;
  const connect = (next: Folder | null) => {
    saveFolder(next);
    forgetNews();
    setConnecting(false);
    setFolder(next);
  };
  if (loader.state.step !== "choose") {
    return <Loading loader={loader} setlist={setlist} back={back} from="drive" />;
  }
  if (!folder && !connecting) {
    return <Start onChoose={loader.start} onConnect={() => setConnecting(true)} back={back} />;
  }
  if (!folder) {
    const start = (
      <BackLink href={`#carpeta${id && `/${id}`}`} onClick={() => setConnecting(false)}>
        Canciones de Drive
      </BackLink>
    );
    return <Connect onConnect={connect} back={start} />;
  }
  return (
    <Contents
      folder={folder}
      onBring={(files) => {
        forgetNews();
        loader.startFromAfar(distant(files, folder));
      }}
      onLeave={() => connect(null)}
      back={back}
    />
  );
}

/** Se abrió la invitación de otro equipo. Se pregunta: el enlace lo pudo mandar cualquiera. */
export function InvitedScreen({ id }: { id: string }) {
  const [folder] = useState(() => readInvitation(id));
  const [now] = useState(savedFolder);
  const back = <BackLink />;
  if (!folder) {
    return (
      <Page back={back} tone="no">
        <Title>Esa invitación no sirve</Title>
        <p className="max-w-prose text-lg text-soft">
          Puede haberse cortado al mandarla. Pedila de nuevo.
        </p>
      </Page>
    );
  }
  return (
    <Page back={back}>
      <Title>{`Conectar la carpeta «${folder.name}»`}</Title>
      <p className="max-w-prose text-lg text-soft text-pretty">
        Vas a poder traer las canciones que hay en esa carpeta de Drive. De este equipo no se sube
        nada.
        {now && now.id !== folder.id && ` Reemplaza a «${now.name}», que es la que está conectada.`}
      </p>
      <Button
        main
        icon={CloudDownload}
        className="self-start"
        onClick={() => {
          saveFolder(folder);
          forgetNews();
          location.replace("#carpeta");
        }}
      >
        Conectarla
      </Button>
    </Page>
  );
}

interface ConnectProps {
  onConnect: (folder: Folder) => void;
  back: ReactNode;
}

/** Hay varias maneras de elegir de Drive, y cada equipo tiene la suya. */
const STEPS = {
  android: [
    "Tocá «Elegir en Drive». Se abre la ventana del celu para elegir archivos.",
    "Arriba a la izquierda, tocá las tres rayitas y elegí Drive. Después entrá a la carpeta.",
    "Mantené apretada la primera canción, tocá las demás y después «Seleccionar».",
  ],
  apple: [
    "Tocá «Elegir en Drive» y después «Seleccionar archivos».",
    "En «Explorar», elegí Drive. Tiene que estar instalada la app de Drive.",
    "Entrá a la carpeta, marcá las canciones y tocá «Abrir».",
  ],
  computer: [
    "Abrí la carpeta en drive.google.com, tocá su nombre y elegí «Descargar».",
    "Drive la baja en uno o varios ZIP.",
    "Elegilos acá todos juntos, así como vinieron.",
  ],
};
function wayHere(): keyof typeof STEPS {
  if (matchMedia("(hover: hover) and (pointer: fine)").matches) return "computer";
  return isApple(navigator.userAgent, navigator.maxTouchPoints) ? "apple" : "android";
}

interface StartProps {
  onChoose: (chosen: Promise<readonly Chosen[]>) => void;
  onConnect: () => void;
  back: ReactNode;
}

/** Sin nada para configurar: cualquiera que pueda ver la carpeta en Drive ya puede traer las canciones. */
function Start({ onChoose, onConnect, back }: StartProps) {
  const [way] = useState(wayHere);
  const id = useId();
  return (
    <Page back={back}>
      <Title>Canciones de Drive</Title>
      <section aria-label="Elegirlas" className={`grid gap-5 sm:max-w-xl ${PANEL}`}>
        <ol className="grid list-decimal gap-2.5 pl-5 text-lg leading-snug marker:font-semibold marker:text-soft">
          {STEPS[way].map((step) => (
            <li key={step} className="text-pretty">
              {step}
            </li>
          ))}
        </ol>
        <Pick id={id} icon={CloudDownload} main onPick={onChoose}>
          {way === "computer" ? "Elegir los ZIP" : "Elegir en Drive"}
        </Pick>
        <p className="text-[0.9375rem] leading-snug text-soft text-pretty">
          Las que ya están en este equipo no se cargan de nuevo: podés elegirlas todas siempre.
        </p>
      </section>
      <section aria-label="Dejarla conectada" className={`grid gap-4 sm:max-w-xl ${PANEL}`}>
        <div>
          <h2 className="text-xl leading-tight font-semibold tracking-tight">
            Dejarla conectada, si querés
          </h2>
          <p className="mt-1.5 text-[0.9375rem] leading-snug text-soft text-pretty">
            Así la app avisa sola cuando hay canciones nuevas, y las trae con un toque.
            {!OWN_KEY &&
              " No hace falta para usar Drive: la prepara una sola persona, y los demás entran con su invitación."}
          </p>
        </div>
        <Button icon={Link2} onClick={onConnect} className="min-h-12! text-base!">
          {OWN_KEY ? "Conectar la carpeta" : "Conectarla o usar una invitación"}
        </Button>
      </section>
    </Page>
  );
}

function Connect({ onConnect, back }: ConnectProps) {
  const [text, setText] = useState("");
  const [key, setKey] = useState(OWN_KEY);
  const [trouble, setTrouble] = useState("");
  const [asking, setAsking] = useState(false);
  const [help, setHelp] = useState(false);
  const pasted = readPasted(text);
  const invited = pasted?.kind === "invitation";
  const ready = invited || (pasted?.kind === "folder" && isKey(key));
  const connect = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || asking) return;
    const folder =
      pasted.kind === "invitation" ? pasted.folder : { ...pasted, key: key.trim(), name: "" };
    setTrouble("");
    setAsking(true);
    try {
      const { name } = await look(folder, new AbortController().signal);
      const { id, resource, key } = folder;
      onConnect({ id, resource, key, name });
    } catch (error) {
      const problem = error instanceof DriveError ? error.problem : "unknown";
      setTrouble(
        problem === "offline" ? "No hay internet. Conectate y probá de nuevo." : UNREACHED[problem],
      );
      setAsking(false);
    }
  };
  return (
    <Page back={back}>
      <Title>Carpeta de Drive</Title>
      <p className="-mt-2 max-w-prose text-lg text-soft text-pretty flat:mt-0 flat:text-base">
        Se la conecta una sola vez, y desde cada equipo traés las que faltan con un toque. Si te
        mandaron una invitación, pegala entera y listo.
      </p>
      <form onSubmit={connect} className="grid gap-5 sm:max-w-xl">
        <Field
          label="El enlace de la carpeta, o la invitación de otro equipo"
          value={text}
          placeholder="https://drive.google.com/…"
          onChange={(text) => {
            setText(text);
            setTrouble("");
          }}
          wrong={
            pasted?.kind === "file"
              ? "Ese es el enlace de un archivo. Hace falta el de la carpeta."
              : text.trim() && !pasted
                ? "Ese no es el enlace de una carpeta de Drive. Copialo entero."
                : ""
          }
        />
        {!invited && !OWN_KEY && (
          <div className="grid gap-3">
            <Field
              label="La llave de Google"
              value={key}
              placeholder="AIza…"
              onChange={(key) => {
                setKey(key.trim());
                setTrouble("");
              }}
              wrong=""
            />
            <Button
              icon={CircleHelp}
              aria-haspopup="dialog"
              onClick={() => setHelp(true)}
              className="justify-self-start min-h-12! text-base!"
            >
              Cómo conseguirla
            </Button>
          </div>
        )}
        {trouble && (
          <p role="alert" data-tone="no" className="text-lg text-bright text-pretty">
            {trouble}
          </p>
        )}
        <Button main type="submit" disabled={!ready || asking} className="sm:justify-self-start">
          {asking ? "Mirando la carpeta" : "Conectar"}
        </Button>
      </form>
      <p className="max-w-prose text-[0.9375rem] leading-snug text-soft text-pretty">
        La carpeta tiene que estar compartida con «Cualquier persona con el enlace». Quien tenga ese
        enlace puede bajar las canciones: pasalo solo a tu equipo.
      </p>
      {help && <KeyHelp onClose={() => setHelp(false)} />}
    </Page>
  );
}

interface FieldProps {
  label: string;
  value: string;
  placeholder: string;
  onChange: (text: string) => void;
  /** Qué tiene de malo lo que hay escrito. */
  wrong: string;
}

function Field({ label, value, placeholder, onChange, wrong }: FieldProps) {
  const id = useId();
  return (
    <div className="grid gap-2">
      <label htmlFor={id} className="text-[0.9375rem] text-soft">
        {label}
      </label>
      <input
        id={id}
        type="text"
        value={value}
        placeholder={placeholder}
        aria-invalid={wrong !== ""}
        aria-describedby={wrong ? `${id}-mal` : undefined}
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        className="block h-13 w-full rounded-xl bg-deep px-4 text-lg font-medium text-ink inset-ring inset-ring-line select-text placeholder:font-normal placeholder:text-soft/70"
      />
      {wrong && (
        <p id={`${id}-mal`} data-tone="careful" className="text-[0.9375rem] text-bright">
          {wrong}
        </p>
      )}
    </div>
  );
}

const KeyHelp = ({ onClose }: { onClose: () => void }) => (
  <Sheet
    title="Cómo conseguir la llave"
    detail="Es gratis y no pide tarjeta. La consigue una sola persona, una sola vez: a los demás equipos les llega con la invitación. Es más cómodo desde una compu."
    onClose={onClose}
  >
    {() => (
      <ol className="grid list-decimal gap-3 pl-5 leading-snug text-soft marker:font-semibold marker:text-ink">
        <li>
          Entrá a <b className="font-semibold text-ink select-text">console.cloud.google.com</b> con
          una cuenta de Google y creá un proyecto. El nombre es lo de menos.
        </li>
        <li>
          Buscá <b className="font-semibold text-ink">Google Drive API</b> y tocá «Habilitar».
        </li>
        <li>En «Credenciales», tocá «Crear credenciales» y elegí «Clave de API».</li>
        <li>
          En las restricciones de esa clave, dejá que sirva solo para «Google Drive API». Las de
          sitios web dejalas sin poner.
        </li>
        <li>Copiá la clave y pegala acá.</li>
      </ol>
    )}
  </Sheet>
);

interface ContentsProps {
  folder: Folder;
  onBring: (files: readonly DriveFile[]) => void;
  onLeave: () => void;
  back: ReactNode;
}

function Contents({ folder, onBring, onLeave, back }: ContentsProps) {
  const [turn, setTurn] = useState(0);
  const inside = useInside(folder, turn);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [open, setOpen] = useState<"leave" | null>(null);
  const [shared, setShared] = useState<"sent" | "copied" | "manual" | null>(null);
  const code = invitation(folder);
  const invite = PASTED
    ? `Carpeta de canciones para WorshipFlow. Copiá este mensaje y pegalo en Cargar, De una carpeta de Drive.\ncarpeta:${code}`
    : `Carpeta de canciones para WorshipFlow: ${location.origin}/#conectar/${code}`;
  const fresh = inside.step === "seen" ? inside.fresh : [];
  const chosen = fresh.filter(({ id }) => !left.has(id));
  const weight = chosen.reduce((sum, { size }) => sum + size, 0);
  const toggle = (id: string) => {
    const next = new Set(left);
    if (!next.delete(id)) next.add(id);
    setLeft(next);
  };
  return (
    <Page back={back}>
      <Title>{folder.name || "Carpeta de Drive"}</Title>
      {inside.step === "looking" && (
        <p role="status" className="text-lg text-soft">
          Mirando qué hay en la carpeta
        </p>
      )}
      {inside.step === "failed" && (
        <section role="alert" data-tone="no" className={`grid gap-4 ${PANEL}`}>
          <p className="text-lg text-bright text-pretty">
            {inside.problem === "offline"
              ? "No hay internet. Las canciones que ya trajiste se tocan igual."
              : UNREACHED[inside.problem]}
          </p>
          <Button icon={RefreshCw} onClick={() => setTurn(turn + 1)} className="justify-self-start">
            Probar de nuevo
          </Button>
        </section>
      )}
      {inside.step === "seen" && (
        <>
          <p role="status" className="-mt-2 text-lg text-soft">
            {summary(inside.all.length, fresh.length)}
          </p>
          {fresh.length > 0 && (
            <>
              <Button
                main
                icon={CloudDownload}
                disabled={chosen.length === 0}
                onClick={() => onBring(chosen)}
                className="sm:self-start"
              >
                {bringText(chosen.length, weight)}
              </Button>
              <ul aria-label="Para traer" className="grid gap-2.5 sm:grid-cols-2">
                {fresh.map((file) => (
                  <Row
                    key={file.id}
                    file={file}
                    on={!left.has(file.id)}
                    onToggle={() => toggle(file.id)}
                  />
                ))}
              </ul>
            </>
          )}
        </>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-x-6 gap-y-2 pt-2">
        <Button
          icon={Send}
          onClick={() => shareText(invite).then(setShared)}
          className="min-h-12! text-base!"
        >
          Conectar otro equipo
        </Button>
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setOpen("leave")}
          className="inline-flex min-h-12 items-center gap-2.5 text-soft transition hover:text-ink"
        >
          <Unlink aria-hidden className="size-5" />
          Desconectarla
        </button>
      </div>
      {shared === "copied" && (
        <p role="status" className="-mt-3 text-soft">
          Se copió la invitación. Pegala en un mensaje para la otra persona.
        </p>
      )}
      {shared === "manual" && (
        <p className="-mt-3 text-sm text-soft wrap-anywhere select-text">{invite}</p>
      )}
      {open === "leave" && (
        <Sheet
          title="¿Desconectar la carpeta?"
          detail="Las canciones que ya trajiste quedan en este equipo, y en Drive no cambia nada."
          onClose={() => setOpen(null)}
        >
          {(close) => (
            <div className="grid gap-3">
              <Button icon={Unlink} onClick={onLeave}>
                Desconectarla
              </Button>
              <Button main onClick={close}>
                Dejarla
              </Button>
            </div>
          )}
        </Sheet>
      )}
    </Page>
  );
}

function summary(all: number, fresh: number): string {
  if (all === 0) return "No hay ningún ZIP en esta carpeta.";
  const total = all === 1 ? "Hay una canción" : `Hay ${all} canciones`;
  if (fresh === 0)
    return all === 1 ? `${total}, y ya la tenés.` : `${total}, y ya las tenés todas.`;
  if (fresh === all)
    return `${total}, y en este equipo ${all === 1 ? "no está" : "no está ninguna"}.`;
  return `${total}. En este equipo ${fresh === 1 ? "falta una" : `faltan ${fresh}`}.`;
}

function bringText(count: number, bytes: number): string {
  if (count === 0) return "Elegí cuáles traer";
  const songs = count === 1 ? "Traer una canción" : `Traer ${count} canciones`;
  return bytes > 0 ? `${songs}, ${sizeText(bytes)}` : songs;
}

function Row({ file, on, onToggle }: { file: DriveFile; on: boolean; onToggle: () => void }) {
  const { title, credits } = told(file.name, []);
  const weight = file.size > 0 ? sizeText(file.size) : "";
  const detail = [credits, weight].filter(Boolean).join(" · ");
  return <CheckRow title={title} detail={detail} on={on} onToggle={onToggle} />;
}
