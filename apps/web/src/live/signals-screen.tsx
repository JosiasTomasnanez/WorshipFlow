import { Cable, FileDown, Lightbulb, Projector, Timer } from "lucide-react";
import { type ReactNode, useEffect, useState, useSyncExternalStore } from "react";
import type { SectionKind } from "../song/demo";
import { type Recording, toSong } from "../song/recording";
import { useSongs } from "../song/use-saved";
import { PANEL, Page, Title } from "../ui/page";
import { saveFile } from "../ui/save-file";
import { Switch } from "../ui/switch";
import { midi } from "./midi";
import { midiTrouble } from "./midi-text";
import { NoteRow, Try } from "./note-row";
import { noteText } from "./pedals";
import { knock } from "./signaler";
import {
  CHANNELS,
  deckText,
  HIGHEST,
  LAST_FIRST,
  noteOf,
  PARTS,
  type Signals,
  savedSignals,
  saveSignals,
  toldOf,
} from "./signals";

/** A qué programas se les avisa mientras tocan, y con qué notas. */
export function SignalsScreen() {
  const [signals, setSignals] = useState(savedSignals);
  const [full, setFull] = useState(false);
  useSyncExternalStore(midi.watch, () => midi.version);
  const { state, outputs } = midi;
  // Si ya lo venían usando, no hay nada que preguntar.
  useEffect(() => {
    if (toldOf(savedSignals()).length > 0) midi.connect();
  }, []);
  const change = (news: Partial<Signals>) => {
    const next = { ...signals, ...news };
    setSignals(next);
    setFull(!saveSignals(next));
  };
  const { to, words, songs, parts, clock } = signals;
  const there = to !== null && outputs.includes(to);
  const attempt = (note: number, force: number) =>
    there ? () => knock(signals, note, force) : undefined;
  return (
    <Page>
      <div className="-order-2">
        <Title>Letra y luces</Title>
        <p className="mt-3 max-w-prose text-lg text-soft text-pretty">
          Mientras tocan, la app le avisa a otro programa qué letra va y qué parte empieza. El que
          proyecta y el de las luces pasan solos, aunque salten o repitan.
        </p>
      </div>
      <Where signals={signals} onChange={change} />
      {full && (
        <p role="alert" className="text-soft">
          No se pudo guardar: este equipo no tiene lugar.
        </p>
      )}
      {(state === "on" || toldOf(signals).length > 0) && (
        <>
          <Group icon={Projector} title="Para el que proyecta la letra">
            <Switch
              label="Pasar las diapositivas"
              detail="Medio compás antes de que se cante, para llegar a leerla."
              on={words}
              onChange={(words) => change({ words })}
            />
            {words && (
              <ul className="space-y-5 border-line border-t pt-5">
                <NoteRow
                  name="Mostrar una diapositiva"
                  detail="Cuál es va en la fuerza de la nota: con fuerza 3, la tercera."
                  note={signals.slide}
                  onChange={(slide) => change({ slide })}
                  onTry={attempt(signals.slide, 1)}
                />
                <NoteRow
                  name="Dejar la pantalla sin letra"
                  detail="Cuando no se canta."
                  note={signals.blank}
                  onChange={(blank) => change({ blank })}
                  onTry={attempt(signals.blank, HIGHEST)}
                />
              </ul>
            )}
            <div className="border-line border-t pt-3">
              <Switch
                label="Abrir cada canción"
                detail="Por su lugar en el repertorio. Allá tienen que estar las mismas y en el mismo orden."
                on={songs}
                onChange={(songs) => change({ songs })}
              />
            </div>
            {songs && (
              <ul>
                <NoteRow
                  name="Abrir una canción"
                  detail="Su lugar va en la fuerza de la nota."
                  note={signals.song}
                  onChange={(song) => change({ song })}
                  onTry={attempt(signals.song, 1)}
                />
              </ul>
            )}
            <p className="border-line border-t pt-4 text-[0.9375rem] text-soft text-pretty">
              Estos números son los de ProPresenter 7 si en su mapa MIDI ponés 0 arriba y tocás
              «Auto Fill». Fijate que coincidan, y si alguno es otro cambialo acá.
            </p>
          </Group>
          <Group icon={Lightbulb} title="Para el de las luces">
            <Switch
              label="Avisar qué parte empieza"
              detail="Una nota distinta para cada una: a cada nota le ponés su escena de luces."
              on={parts}
              onChange={(parts) => change({ parts })}
            />
            {parts && (
              <ul className="space-y-3 border-line border-t pt-5">
                <NoteRow
                  name="La primera nota"
                  detail="Las demás van una atrás de la otra."
                  note={signals.first}
                  most={LAST_FIRST}
                  onChange={(first) => change({ first })}
                  onTry={null}
                />
                {(Object.keys(PARTS) as SectionKind[]).map((kind) => (
                  <li key={kind} data-tone={kind} className="flex items-center gap-3">
                    <span aria-hidden className="h-8 w-1 shrink-0 rounded-full bg-bright" />
                    <span className="min-w-0 flex-1 font-semibold tracking-tight">
                      {PARTS[kind]}
                    </span>
                    <span className="font-mono text-sm whitespace-nowrap text-soft">
                      {noteText(noteOf(kind, signals))}
                    </span>
                    <Try name={PARTS[kind]} onTry={attempt(noteOf(kind, signals), HIGHEST)} />
                  </li>
                ))}
              </ul>
            )}
          </Group>
          <Group icon={Timer} title="El tempo, para los efectos">
            <p className="text-soft text-pretty">
              Un delay, un arpegio o unas luces que se mueven solas pueden seguir el tempo de cada
              canción. Allá se llama «MIDI Clock» o reloj externo.
            </p>
            <Pick
              label="A quién mandarle el tempo"
              to={clock}
              onChange={(clock) => change({ clock })}
            />
            {clock !== null && (
              <p className="text-[0.9375rem] text-soft text-pretty">
                {outputs.includes(clock)
                  ? "Va desde que la app cuenta. Arranca con el primer compás y para cuando paran."
                  : `No se ve ${clock}. Cuando aparezca, se conecta solo.`}
              </p>
            )}
          </Group>
          {words && <Decks />}
        </>
      )}
    </Page>
  );
}

interface GroupProps {
  icon: typeof Cable;
  title: string;
  children: ReactNode;
}

const Group = ({ icon: Icon, title, children }: GroupProps) => (
  <section aria-label={title} className={`${PANEL} space-y-4`}>
    <h2 className="flex items-center gap-3 text-lg font-semibold tracking-tight">
      <Icon aria-hidden className="size-6 shrink-0" />
      {title}
    </h2>
    {children}
  </section>
);

const FIELD =
  "h-12 w-full min-w-0 rounded-xl bg-ground pr-8 pl-3 text-base inset-ring inset-ring-line";

interface PickProps {
  label: string;
  to: string | null;
  onChange: (to: string | null) => void;
}

/** Uno de los conectados, o ninguno. El que eligieron sigue en la lista aunque no esté: puede volver. */
const Pick = ({ label, to, onChange }: PickProps) => (
  <select
    aria-label={label}
    value={to ?? ""}
    onChange={({ target }) => onChange(target.value || null)}
    className={FIELD}
  >
    <option value="">A nadie</option>
    {[...new Set([...midi.outputs, ...(to === null ? [] : [to])])].map((name) => (
      <option key={name} value={name}>
        {name}
      </option>
    ))}
  </select>
);

interface WhereProps {
  signals: Signals;
  onChange: (news: Partial<Signals>) => void;
}

/** A cuál se le avisa. */
function Where({ signals: { to, channel }, onChange }: WhereProps) {
  const { state, outputs } = midi;
  return (
    <section aria-label="A quién avisarle" className={`${PANEL} space-y-4`}>
      <div className="flex items-start gap-3.5">
        <Cable aria-hidden className="mt-0.5 size-7 shrink-0" />
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight">A quién avisarle</h2>
          <p role="status" className="mt-0.5 text-soft text-pretty wrap-anywhere">
            {midiTrouble(state, "") ?? advice(state === "on", outputs, to)}
          </p>
        </div>
      </div>
      {state === "on" && (outputs.length > 0 || to !== null) && (
        <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
          <Pick label="A quién avisarle" to={to} onChange={(to) => onChange({ to })} />
          <select
            aria-label="Canal MIDI"
            value={channel}
            onChange={({ target }) => onChange({ channel: Number(target.value) })}
            className={FIELD}
          >
            {Array.from({ length: CHANNELS }, (_, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: son siempre los mismos.
              <option key={index} value={index + 1}>{`Canal ${index + 1}`}</option>
            ))}
          </select>
        </div>
      )}
      {(state === "ask" || state === "asking" || state === "refused") && (
        <button
          type="button"
          disabled={state === "asking"}
          onClick={() => midi.connect()}
          className="key min-h-12 w-full rounded-xl px-5 font-semibold tracking-tight disabled:opacity-60 sm:w-auto"
        >
          {state === "refused" ? "Probar de nuevo" : "Buscar"}
        </button>
      )}
      {state === "on" && (
        <p className="text-[0.9375rem] text-soft text-pretty">
          Si el programa está en esta misma compu, hace falta un cable MIDI virtual: en Mac ya viene
          y se llama «IAC», y en Windows lo pone un programa gratis, loopMIDI. Si está en otra, un
          cable MIDI por USB.
        </p>
      )}
    </section>
  );
}

function advice(ready: boolean, outputs: readonly string[], to: string | null): string {
  if (!ready) return "La app busca los programas y los aparatos MIDI que estén conectados.";
  if (to !== null && outputs.includes(to)) return `Conectado: ${to}. Con «Probar» ves qué hace.`;
  if (to !== null) return `No se ve ${to}. Cuando aparezca, se conecta solo.`;
  return outputs.length === 0
    ? "No hay ninguno conectado. Cuando lo haya, aparece solo."
    : "Elegí uno.";
}

const sung = ({ lines }: Recording) => lines.some(({ text }) => text.trim());

/** La letra de cada canción, para que las diapositivas de allá tengan el mismo número que las de acá. */
function Decks() {
  const songs = useSongs()?.filter(sung) ?? [];
  const [failed, setFailed] = useState(false);
  const save = async (recording: Recording) => {
    const name = `${recording.title.replace(/[\\/:*?"<>|]/g, " ").trim() || "Letra"}.txt`;
    const file = new File([deckText(toSong(recording))], name, { type: "text/plain" });
    setFailed((await saveFile(file, () => {})) === "failed");
  };
  return (
    <Group icon={FileDown} title="La misma letra allá">
      <p className="text-soft text-pretty">
        La diapositiva 3 de allá tiene que ser la 3 de acá. Guardá la letra y abrila en el otro
        programa: cada renglón vacío es otra diapositiva, y el coro va una sola vez.
      </p>
      {failed && (
        <p role="alert" className="text-soft">
          No se pudo guardar. Probá de nuevo.
        </p>
      )}
      {songs.length === 0 ? (
        <p className="text-soft">Todavía no hay canciones con letra en este equipo.</p>
      ) : (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {songs.map((song) => (
            <li key={song.id}>
              <button
                type="button"
                aria-label={`Guardar la letra de ${song.title}`}
                onClick={() => save(song)}
                className="flex min-h-12 w-full items-center gap-3 rounded-xl bg-ground px-3.5 py-2 text-left inset-ring inset-ring-line"
              >
                <span className="line-clamp-2 min-w-0 flex-1 leading-tight font-semibold tracking-tight wrap-anywhere">
                  {song.title}
                </span>
                <FileDown aria-hidden className="size-5 shrink-0 text-soft" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Group>
  );
}
