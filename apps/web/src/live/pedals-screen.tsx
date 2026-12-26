import { Cable, Check, Footprints, Keyboard, Lightbulb } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { PANEL, Page, Title } from "../ui/page";
import { Sheet } from "../ui/sheet";
import { SHORTCUTS, usualDeed } from "./keys";
import { midi } from "./midi";
import { midiTrouble } from "./midi-text";
import {
  DEEDS,
  type Deed,
  type Pedal,
  pressName,
  savedPedals,
  savePedals,
  withPedal,
} from "./pedals";
import { useOwnMidi, usePresses } from "./use-presses";

/** Con estas se anda por la pantalla: si se las eligiera, ya no se podría salir. */
const RESERVED = new Set(["Tab", "Escape", "Shift", "CapsLock", "Unidentified", "Dead"]);

/** Qué hace cada pedal o cada tecla. Se la aprieta y se elige. */
export function PedalsScreen() {
  const [pedals, setPedals] = useState(savedPedals);
  const [chosen, setChosen] = useState<string | null>(null);
  const [full, setFull] = useState(false);
  useOwnMidi();
  usePresses((press, event) => {
    if (chosen !== null || event?.repeat || RESERVED.has(press)) return;
    event?.preventDefault();
    setChosen(press);
  });
  const change = (press: string, deed: Deed | null) => {
    const next = withPedal(pedals, press, deed);
    setPedals(next);
    setFull(!savePedals(next));
  };
  return (
    <Page>
      <div className="-order-2">
        <Title>Pedales y teclas</Title>
        <p className="mt-3 text-lg text-soft text-pretty">
          Para manejar la música sin tocar la pantalla. Lo que elijas vale para este equipo.
        </p>
      </div>
      <section className={`${PANEL} flex items-center gap-4`}>
        <Footprints aria-hidden className="size-9 shrink-0" />
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Apretá el pedal o la tecla</h2>
          <p className="mt-0.5 text-soft text-pretty">Aparece acá, y elegís qué hace.</p>
        </div>
      </section>
      {full && (
        <p role="alert" className="text-soft">
          No se pudo guardar: este equipo no tiene lugar.
        </p>
      )}
      {pedals.length > 0 && (
        <Rows
          title="Los que elegiste"
          rows={pedals.map(({ press, deed }) => ({ press, name: pressName(press), deed }))}
          onPick={setChosen}
        />
      )}
      <Keyboards />
      <Rows
        title="Los que ya vienen"
        rows={SHORTCUTS.flatMap(({ keys, deed }) =>
          keys
            .filter((press) => !pedals.some((one) => one.press === press))
            .map((press) => ({ press, name: pressName(press), deed })),
        )}
        onPick={setChosen}
      />
      <p className="text-sm text-soft text-pretty">
        Un pedal de pasar páginas manda Page Down y Page Up, o las flechas.
      </p>
      <a href="#avisos" className="flex min-h-11 items-center gap-2.5 self-start text-soft">
        <Lightbulb aria-hidden className="size-5 shrink-0" />
        <span className="underline decoration-line underline-offset-4">
          Que la app maneje la letra y las luces de otro programa
        </span>
      </a>
      {chosen !== null && (
        <DeedSheet
          press={chosen}
          pedals={pedals}
          onChange={(deed) => change(chosen, deed)}
          onClose={() => setChosen(null)}
        />
      )}
    </Page>
  );
}

interface RowsProps {
  title: string;
  rows: readonly { press: string; name: string; deed: Deed }[];
  onPick: (press: string) => void;
}

const Rows = ({ title, rows, onPick }: RowsProps) => (
  <section aria-label={title} className="space-y-2">
    <h2 className="text-[0.9375rem] text-soft">{title}</h2>
    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {rows.map(({ press, name, deed }) => (
        <li key={press}>
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => onPick(press)}
            className="flex min-h-13 w-full items-center gap-3 rounded-xl bg-deep px-3.5 py-2.5 text-left inset-ring inset-ring-line"
          >
            <kbd className="shrink-0 rounded-md bg-raised px-2 py-1 font-mono text-sm inset-ring inset-ring-line">
              {name}
            </kbd>
            <span className="min-w-0 leading-snug text-pretty">{DEEDS[deed].does}</span>
          </button>
        </li>
      ))}
    </ul>
  </section>
);

interface DeedSheetProps {
  press: string;
  pedals: readonly Pedal[];
  onChange: (deed: Deed | null) => void;
  onClose: () => void;
}

function DeedSheet({ press, pedals, onChange, onClose }: DeedSheetProps) {
  const own = pedals.find((one) => one.press === press)?.deed;
  const usual = usualDeed(press);
  const now = own ?? usual ?? "nothing";
  return (
    <Sheet title={pressName(press)} detail="¿Qué hace al apretarlo?" onClose={onClose}>
      {(close) => (
        <ul className="grid grid-cols-1 gap-2">
          {(Object.keys(DEEDS) as Deed[]).map((deed) => (
            <li key={deed}>
              <button
                type="button"
                aria-pressed={deed === now}
                onClick={() => {
                  // Lo que haría igual sin elegirlo no hace falta guardarlo.
                  onChange(deed === (usual ?? "nothing") ? null : deed);
                  close();
                }}
                className="flex min-h-12 w-full items-center gap-3 rounded-xl bg-deep px-4 py-2.5 text-left font-medium inset-ring inset-ring-line aria-pressed:bg-white/14 aria-pressed:inset-ring-soft"
              >
                <span className="min-w-0 flex-1 text-pretty">{DEEDS[deed].does}</span>
                {deed === now && <Check aria-hidden className="size-5 shrink-0" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

/** Los teclados y las pedaleras MIDI. Antes de usarlos, el navegador le pregunta a quien lo tiene. */
function Keyboards() {
  const state = useSyncExternalStore(midi.watch, () => midi.state);
  const names = useSyncExternalStore(midi.watch, () => midi.names);
  const Icon = state === "on" && names.length > 0 ? Cable : Keyboard;
  return (
    <section aria-label="Teclado MIDI" className={`${PANEL} space-y-3`}>
      <div className="flex items-start gap-3">
        <Icon aria-hidden className="mt-0.5 size-6 shrink-0" />
        <div className="min-w-0">
          <h2 className="font-semibold tracking-tight">Teclado o pedalera MIDI</h2>
          <p role="status" className="mt-0.5 text-soft wrap-anywhere text-pretty">
            {midiText(state, names)}
          </p>
        </div>
      </div>
      {(state === "ask" || state === "refused" || state === "asking") && (
        <button
          type="button"
          disabled={state === "asking"}
          onClick={() => midi.connect()}
          className="key min-h-12 w-full rounded-xl px-5 font-semibold tracking-tight disabled:opacity-60 sm:w-auto"
        >
          {state === "refused" ? "Probar de nuevo" : "Conectarlo"}
        </button>
      )}
    </section>
  );
}

function midiText(state: typeof midi.state, names: readonly string[]): string {
  const trouble = midiTrouble(state, "Un pedal de pasar páginas anda igual.");
  if (trouble) return trouble;
  if (state !== "on") {
    return "Enchufalo por USB y conectalo. Elegís qué teclas hacen algo: las demás se tocan como siempre.";
  }
  if (names.length === 0) return "No hay ninguno enchufado. Cuando lo enchufes, aparece solo.";
  return `Conectado: ${names.join(", ")}. Apretá la tecla o el pedal que quieras usar.`;
}
