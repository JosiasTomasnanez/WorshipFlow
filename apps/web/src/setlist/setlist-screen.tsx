import {
  CalendarDays,
  Copy,
  ListChecks,
  ListPlus,
  type LucideIcon,
  Play,
  Share2,
  Smartphone,
  Trash2,
  Waves,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Field } from "../adjust/field";
import { CopySheet } from "../copy/copy-sheet";
import { copySetlist } from "../copy/make-copy";
import { arrangeAt } from "../live/parts-screen";
import { added, calledIn, offered, retitled, without } from "../song/arrangements";
import { savedNotation } from "../song/chords";
import { HYMN } from "../song/demo";
import { library } from "../song/library";
import { AS_RECORDED, sameManner } from "../song/manner";
import { momentText } from "../song/moment";
import { type ChangeOrders, changeOrders } from "../song/orders";
import type { Recording } from "../song/recording";
import {
  asText,
  between,
  copied,
  type Entry,
  headline,
  lastingName,
  MOST,
  moved,
  newId,
  newSetlist,
  type Planned,
  planned,
  type Setlist,
} from "../song/setlist";
import { removeSetlist, setlists } from "../song/setlists";
import { useSetlist, useSongs } from "../song/use-saved";
import { Button } from "../ui/button";
import { MannerSheet } from "../ui/manner-sheet";
import { PANEL, Page, Title } from "../ui/page";
import { shareText } from "../ui/share";
import { Sheet } from "../ui/sheet";
import { minutes } from "../ui/time";
import { useReorder } from "../ui/use-reorder";
import { aboutEntry, everySong, lastingAll, songCount } from "./about";
import { EntryRow } from "./entry-row";
import { EntrySheet } from "./entry-sheet";
import { MomentSheet } from "./moment-sheet";
import { OrderSheet } from "./order-sheet";
import { PassSheet } from "./pass-sheet";
import { PickSheet } from "./pick-sheet";
import { useSetlistEdit } from "./use-setlist-edit";

/** Armar el repertorio de una fecha: qué va, en qué orden y cómo se pasa de una cosa a la otra. */
export function SetlistScreen({ id }: { id: string }) {
  const songs = useSongs();
  const [fresh] = useState(() => (id === "nuevo" ? newSetlist(new Date()) : null));
  const found = useSetlist(id);
  const setlist = fresh ?? found;
  if (!songs || setlist === undefined) return null;
  return setlist ? <Edit loaded={setlist} songs={songs} /> : <NoSetlist />;
}

/** Se llegó con la dirección de uno que en este equipo no está. */
export const NoSetlist = () => (
  <Page>
    <Title arrived>Este repertorio no está en este equipo</Title>
    <p className="max-w-prose text-lg text-soft">
      Puede que lo hayan borrado, o que esté en otro equipo. Cada uno guarda los suyos.
    </p>
  </Page>
);

/** El panel que está abierto, y sobre qué renglón. */
type Open =
  | { panel: "pick" | "moment" | "copy" | "remove" }
  | { panel: "entry" | "manner" | "order" | "pass"; entry: string }
  | null;

function Edit({ loaded, songs: found }: { loaded: Setlist; songs: readonly Recording[] }) {
  const { setlist, unsaved, edit, forget } = useSetlistEdit(loaded);
  const [songs, setSongs] = useState(found);
  const [open, setOpen] = useState<Open>(null);
  const [notation] = useState(savedNotation);
  const [shared, setShared] = useState<"sent" | "copied" | "manual" | null>(null);
  const [now] = useState(() => new Date());
  const every = useMemo(() => everySong(songs), [songs]);
  const { id, name, date, entries } = setlist;
  const aboutOf = (entry: Entry) => aboutEntry(entry, every);
  const change = (entries: readonly Entry[]) => edit((now) => ({ ...now, entries }));
  const move = (from: number, to: number) =>
    edit((now) => ({ ...now, entries: moved(now.entries, from, to) }));
  const reorder = useReorder(move);

  const at = open && "entry" in open ? entries.findIndex((entry) => entry.id === open.entry) : -1;
  const opened = entries[at];
  const about = opened && aboutOf(opened);
  const close = () => setOpen(null);
  const put = (entry: Entry) =>
    edit((now) => ({
      ...now,
      entries: now.entries.map((one) => (one.id === entry.id ? entry : one)),
    }));

  const text = () =>
    asText(setlist, now, (entry) => {
      if ("moment" in entry) {
        return { title: entry.title, detail: momentText(entry.moment, notation) };
      }
      const about = aboutOf(entry);
      const order = about?.form.id && calledIn(about.form, id);
      const facts = about && [about.key, `${about.tempo}`, order].filter(Boolean).join(", ");
      return { title: about?.title ?? entry.title, detail: facts ?? "" };
    });
  const lastKey = entries
    .map((entry) => ("moment" in entry ? entry.moment.key : (aboutOf(entry)?.key ?? "")))
    .findLast(Boolean);
  /** Cambia los órdenes de una canción, y los vuelve a leer: valen también para los otros renglones. */
  const reorderSong = async (song: string, change: ChangeOrders) => {
    await changeOrders(song, change);
    // El himno los guarda aparte: con una lista nueva se lo vuelve a mirar.
    setSongs(song === HYMN ? (now) => [...now] : await library.all());
  };
  const arrange = (entry: Planned, order: string | undefined) => {
    location.hash = arrangeAt(entry.song, order, { setlist: id, entry: entry.id });
  };
  const room = MOST - entries.length;
  const some = entries.length > 0;
  const { title } = headline({ date, name: "" }, now);

  return (
    <Page
      action={
        some ? (
          <a
            href={`#vivo/${id}`}
            className="key-lit inline-flex min-h-12 items-center gap-2.5 rounded-xl px-6 text-lg font-semibold tracking-tight"
          >
            <Play aria-hidden className="size-5 fill-current" />
            Tocar
          </a>
        ) : (
          <span className="min-h-12" />
        )
      }
    >
      <header>
        <DayField
          title={title}
          value={date}
          onChange={(date) => edit((now) => ({ ...now, date }))}
        />
        <Field
          label="Nombre del repertorio"
          value={name}
          placeholder="Ponele un nombre, si querés"
          longest={60}
          onDone={(name) => edit((now) => ({ ...now, name }))}
          className="mt-1 min-h-11 w-full text-lg text-soft"
        />
        {some && (
          <p className="mt-1 text-[0.9375rem] text-soft">
            {`${songCount(entries)} · ${minutes(lastingAll(entries, every))}`}
          </p>
        )}
      </header>
      {unsaved && (
        <p role="alert" data-tone="no" className="text-lg leading-snug text-bright">
          Los últimos cambios no se pudieron guardar. Puede que este equipo se haya quedado sin
          lugar: borrá algo y cambiá cualquier cosa de nuevo.
        </p>
      )}

      {some && (
        <ol ref={reorder.list} aria-label="Repertorio" className="-mb-8">
          {entries.map((entry, index) => (
            <EntryRow
              key={entry.id}
              entry={entry}
              setlist={id}
              about={aboutOf(entry)}
              notation={notation}
              index={index}
              last={index === entries.length - 1}
              reorder={reorder}
              onOpen={() => setOpen({ panel: "entry", entry: entry.id })}
              onPass={() => setOpen({ panel: "pass", entry: entry.id })}
            />
          ))}
        </ol>
      )}

      <div className={some ? "grid gap-2 sm:flex" : `grid gap-4 ${PANEL}`}>
        {!some && (
          <p className="text-lg leading-snug text-soft">
            Elegí las canciones en el orden en que van. Después las podés acomodar.
          </p>
        )}
        <Button
          icon={ListPlus}
          main={!some}
          disabled={room <= 0}
          aria-haspopup="dialog"
          onClick={() => setOpen({ panel: "pick" })}
        >
          Agregar canciones
        </Button>
        <Button
          icon={Waves}
          disabled={room <= 0}
          aria-haspopup="dialog"
          onClick={() => setOpen({ panel: "moment" })}
        >
          Agregar pad o click
        </Button>
      </div>

      {some && (
        <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line pt-3">
          <a href={`#antes/${id}`} className={ASIDE}>
            <ListChecks aria-hidden className="size-5" />
            ¿Está todo listo?
          </a>
          <Aside icon={Share2} onClick={() => shareText(text()).then(setShared)}>
            {shared === "copied" ? "Copiado" : "Mandar la lista"}
          </Aside>
          <Aside icon={Smartphone} onClick={() => setOpen({ panel: "copy" })}>
            Llevarlo a otro equipo
          </Aside>
          <Aside
            icon={Copy}
            onClick={async () => {
              const copy = copied(setlist, now);
              await setlists.put(copy);
              location.hash = `#repertorio/${copy.id}`;
            }}
          >
            Repetirlo otro día
          </Aside>
          <Aside icon={Trash2} tone="no" onClick={() => setOpen({ panel: "remove" })}>
            Borrar el repertorio
          </Aside>
        </div>
      )}
      {shared === "manual" && (
        <pre className={`font-sans whitespace-pre-wrap select-text ${PANEL}`}>{text()}</pre>
      )}

      {open?.panel === "copy" && (
        <CopySheet
          title="Llevarlo a otro equipo"
          detail="El repertorio y todas sus canciones van en un archivo, con las pistas, la letra y la mezcla."
          make={(options) => copySetlist(setlist, now, options)}
          onClose={close}
        />
      )}
      {open?.panel === "pick" && (
        <PickSheet
          songs={every}
          used={new Set(entries.flatMap((entry) => ("song" in entry ? entry.song : [])))}
          notation={notation}
          onPick={(chosen) =>
            change([
              ...entries,
              ...chosen.slice(0, room).map((song) => planned(song, every.get(song)?.title ?? "")),
            ])
          }
          load={{
            href: `#cargar/${id}`,
            // Uno recién empezado todavía no está guardado, y la canción tiene que encontrarlo.
            onClick: () => edit((now) => ({ ...now })),
          }}
          onClose={close}
        />
      )}
      {open?.panel === "moment" && (
        <MomentSheet
          startKey={lastKey ?? ""}
          notation={notation}
          onAdd={(title, moment) => change([...entries, between(title, moment)])}
          onClose={close}
        />
      )}
      {open?.panel === "entry" && opened && (
        <EntrySheet
          entry={opened}
          about={about}
          notation={notation}
          setlist={id}
          place={at}
          count={entries.length}
          onChange={put}
          onManner={() => setOpen({ panel: "manner", entry: opened.id })}
          onOrder={() => {
            if (!about || !("song" in opened)) return;
            // Sin otro para elegir, se va derecho a armarlo.
            if (offered(about.forms, id, opened.order).length === 1) arrange(opened, undefined);
            else setOpen({ panel: "order", entry: opened.id });
          }}
          onMove={(to) => move(at, to)}
          onRemove={() => change(entries.filter((entry) => entry !== opened))}
          onClose={close}
        />
      )}
      {open?.panel === "manner" && about && "song" in opened && (
        <MannerSheet
          detail={`«${about.title}», solo en este repertorio.`}
          recorded={about.recorded}
          value={about.manner}
          usual={every.get(opened.song)?.manner ?? AS_RECORDED}
          notation={notation}
          onDone={(manner) => {
            // Si es como siempre no se anota: así, si un día cambian eso, acá cambia también.
            const usual = every.get(opened.song)?.manner ?? AS_RECORDED;
            put({ ...opened, manner: sameManner(manner, usual) ? undefined : manner });
          }}
          onClose={close}
        />
      )}
      {open?.panel === "order" && about && "song" in opened && (
        <OrderSheet
          detail={`«${about.title}», solo en este repertorio.`}
          forms={about.forms.map((form) => ({
            ...form,
            seconds: form.seconds / about.manner.speed,
          }))}
          value={about.form.id}
          setlist={id}
          onChoose={(order) => put({ ...opened, order })}
          onArrange={(order) => arrange(opened, order)}
          onAdd={async (name, once) => {
            const order = newId();
            const target = once
              ? { id: order, name: lastingName(setlist), setlist: id }
              : { id: order, name };
            await changeOrders(opened.song, (all) => added(all, target, opened.order));
            arrange(opened, order);
          }}
          onRename={(order, name) => reorderSong(opened.song, (all) => retitled(all, order, name))}
          onRemove={(order) => {
            reorderSong(opened.song, (all) => without(all, order));
            if (opened.order === order) put({ ...opened, order: undefined });
          }}
          onClose={close}
        />
      )}
      {open?.panel === "pass" && opened && (
        <PassSheet
          title={about?.title ?? opened.title}
          value={opened.pass}
          onChoose={(pass) => put({ ...opened, pass })}
          onClose={close}
        />
      )}
      {open?.panel === "remove" && (
        <Sheet
          title="¿Borrar este repertorio?"
          detail="Se borra solo la lista. Las canciones quedan."
          onClose={close}
        >
          {(close) => (
            <div className="grid gap-2">
              <Button
                main
                data-tone="no"
                onClick={async () => {
                  forget();
                  await removeSetlist(id);
                  // En la lista ya no está, y con «atrás» no se puede volver a él.
                  location.replace("#inicio");
                }}
              >
                Borrar
              </Button>
              <Button onClick={close}>Dejarlo</Button>
            </div>
          )}
        </Sheet>
      )}
    </Page>
  );
}

interface AsideProps {
  icon: LucideIcon;
  tone?: string;
  onClick: () => void;
  children: ReactNode;
}

const ASIDE = "inline-flex min-h-11 items-center gap-2.5 font-semibold text-soft hover:text-ink";

/** Lo que se hace de vez en cuando. */
const Aside = ({ icon: Icon, tone, onClick, children }: AsideProps) => (
  <button
    type="button"
    data-tone={tone}
    onClick={onClick}
    className={tone ? "inline-flex min-h-11 items-center gap-2.5 font-semibold text-bright" : ASIDE}
  >
    <Icon aria-hidden className="size-5" />
    {children}
  </button>
);

interface DayFieldProps {
  title: string;
  value: string;
  onChange: (day: string) => void;
}

/** El día, escrito como se lo dice. Al tocarlo se abre el almanaque del equipo. */
function DayField({ title, value, onChange }: DayFieldProps) {
  return (
    <div className="relative flex items-start gap-3 rounded-lg has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-bright">
      <h1 className="min-w-0 flex-1 text-3xl leading-tight font-bold tracking-[-0.03em] text-balance sm:text-4xl">
        {title}
      </h1>
      <CalendarDays aria-hidden className="mt-1.5 size-6 shrink-0 text-soft" />
      <input
        type="date"
        aria-label="Día"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onClick={(event) => {
          // Con un mouse solo se abre tocando el dibujito, que acá no se ve.
          if (!matchMedia("(pointer: fine)").matches) return;
          try {
            event.currentTarget.showPicker();
          } catch {
            // Ya estaba abierto.
          }
        }}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
      />
    </div>
  );
}
