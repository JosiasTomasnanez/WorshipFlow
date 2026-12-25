import { Check, CircleHelp, CloudDownload, RefreshCw, Send, Unlink } from "lucide-react";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { BackLink } from "../ui/back-link";
import { Button } from "../ui/button";
import { PANEL, Page, Title } from "../ui/page";
import { shareText } from "../ui/share";
import { Sheet } from "../ui/sheet";
import { shell } from "../ui/shell";
import { sizeText } from "../ui/size-text";
import { told } from "./compose";
import {
  DriveError,
  type DriveFile,
  type Folder,
  invitation,
  isKey,
  look,
  readInvitation,
  readPasted,
  savedFolder,
  saveFolder,
} from "./drive";
import { Loading } from "./load-screen";
import { UNREACHED } from "./reasons";
import { distant, forgetNews, useInside } from "./use-folder";
import { useLoader } from "./use-loader";

/** Las canciones que están en una carpeta de Drive, para todos los equipos. `id` es el repertorio en el que van. */
export function FolderScreen({ id }: { id: string }) {
  const [folder, setFolder] = useState(savedFolder);
  const loader = useLoader(id);
  const setlist = id && `#repertorio/${id}`;
  const back = <BackLink href={`#cargar${id && `/${id}`}`}>Cargar una canción</BackLink>;
  const connect = (next: Folder | null) => {
    saveFolder(next);
    forgetNews();
    setFolder(next);
  };
  if (loader.state.step !== "choose") {
    return <Loading loader={loader} setlist={setlist} back={back} drive />;
  }
  if (!folder) return <Connect onConnect={connect} back={back} />;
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

function Connect({ onConnect, back }: ConnectProps) {
  const [text, setText] = useState("");
  const [key, setKey] = useState("");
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
        Poné los ZIP de las canciones en una carpeta de Google Drive. Se la conecta una sola vez, y
        desde cada equipo traés las que faltan con un toque.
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
        {!invited && (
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
  // La app de Android no tiene dirección: allá se pega.
  const invite = shell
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
  return (
    <li>
      <label className="flex min-h-16 cursor-pointer items-center gap-3.5 rounded-2xl bg-deep p-3.5 inset-ring inset-ring-line has-focus-visible:outline-2 has-focus-visible:outline-offset-2">
        <input type="checkbox" checked={on} onChange={onToggle} className="sr-only" />
        <span
          aria-hidden
          className={`grid size-7 shrink-0 place-items-center rounded-lg inset-ring inset-ring-line ${on ? "bg-bright text-dark" : "bg-ground"}`}
        >
          {on && <Check className="size-5" strokeWidth={3} />}
        </span>
        <span className="min-w-0">
          <span className="line-clamp-2 leading-tight font-semibold tracking-tight wrap-anywhere">
            {title}
          </span>
          <span className="mt-1 block truncate text-[0.875rem] text-soft">
            {[credits, weight].filter(Boolean).join(" · ")}
          </span>
        </span>
      </label>
    </li>
  );
}
