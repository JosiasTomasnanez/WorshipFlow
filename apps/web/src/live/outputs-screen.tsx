import { Cable, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { openAudio } from "../audio/context";
import { isSpread, outputs, setSpread, usable } from "../audio/outputs";
import { pluck } from "../audio/pluck";
import type { Route } from "../audio/protocol";
import { Button } from "../ui/button";
import { PANEL, Page, Title } from "../ui/page";
import { Segments } from "../ui/segments";
import { GROUPS, isGuide, savedRoutes, saveRoutes } from "./mix";
import { MixedUp, OutputRows } from "./output-rows";
import { codeChannel } from "./timecode";
import { TimecodePanel } from "./timecode-panel";

const FAMILIES = [
  { id: "click", name: "Click" },
  { id: "pad", name: "Pad" },
  ...Object.entries(GROUPS)
    .filter(([id]) => id !== "reference")
    .map(([id, name]) => ({ id, name })),
];

/** Con la consola conectada a una compu, por qué canal sale cada cosa. */
export function OutputsScreen() {
  const [on, setOn] = useState(isSpread);
  /** Cuántas hay. Mientras no se elija repartir, hay que preguntarlo con un toque. */
  const [count, setCount] = useState(() => (isSpread() ? outputs() : null));
  const [, setTurn] = useState(0);
  const [sounding, setSounding] = useState<string | null>(null);
  const context = useRef<AudioContext | null>(null);
  const hush = useRef<(() => void) | null>(null);
  const silence = () => {
    hush.current?.();
    hush.current = null;
    void context.current?.close();
    context.current = null;
    setSounding(null);
  };
  useEffect(() => () => void context.current?.close(), []);

  const look = () => {
    // La pudieron enchufar recién: una salida ya abierta no se entera.
    silence();
    context.current = openAudio(48_000);
    setCount(usable(context.current.destination.maxChannelCount));
  };
  const divide = (next: boolean) => {
    silence();
    setSpread(next);
    setOn(next);
  };
  const attempt = (id: string, route: Route) => {
    context.current ??= openAudio(48_000);
    hush.current?.();
    hush.current = pluck(context.current, route, () =>
      setSounding((now) => (now === id ? null : now)),
    );
    setSounding(id);
  };

  const many = count !== null && count > 2;
  return (
    <Page>
      <div className="-order-2">
        <Title>Salidas a la consola</Title>
        <p className="mt-3 max-w-prose text-lg text-soft text-pretty">
          Con la consola o una placa conectada por USB a una compu, cada instrumento puede salir por
          su propio canal. Así el sonidista los regula desde la consola, uno por uno.
        </p>
      </div>
      <section aria-label="Salidas de este equipo" className={`${PANEL} space-y-4`}>
        <div className="flex items-start gap-3.5">
          <Cable aria-hidden className="mt-0.5 size-7 shrink-0" />
          <div role="status" className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight">{headline(count)}</h2>
            <p className="mt-0.5 text-soft text-pretty">{advice(count, on)}</p>
          </div>
        </div>
        {many ? (
          <Segments
            label="Por dónde sale"
            options={[
              { value: "two", name: "Por dos, como con el cable" },
              { value: "many", name: "Cada cosa por su canal" },
            ]}
            value={on ? "many" : "two"}
            onChange={(value) => divide(value === "many")}
            className="*:min-h-11 *:leading-tight *:text-balance"
          />
        ) : (
          <div className="flex flex-wrap gap-3">
            <Button main={count === null} onClick={look}>
              {count === null ? "Ver cuántas tiene" : "Mirar de nuevo"}
            </Button>
            {on && <Button onClick={() => divide(false)}>Usar siempre dos</Button>}
          </div>
        )}
      </section>
      {many && on && (
        <>
          <Spread
            outputs={count}
            sounding={sounding}
            onTry={attempt}
            onSaved={() => setTurn((turn) => turn + 1)}
          />
          <TimecodePanel
            key={count}
            outputs={count}
            onSaved={() => {
              // Lo que se estaba probando puede haber quedado en otro canal.
              silence();
              setTurn((turn) => turn + 1);
            }}
          />
        </>
      )}
    </Page>
  );
}

const headline = (count: number | null) =>
  count === null
    ? "¿Cuántas salidas tiene este equipo?"
    : count === 2
      ? "Dos salidas: izquierda y derecha"
      : `${count} salidas`;

function advice(count: number | null, on: boolean) {
  const plug = "Enchufá la consola por USB y elegila como salida de sonido de la compu.";
  if (count === null) return plug;
  if (count > 2) {
    return on
      ? "Tocá el parlante de cada una y fijate en qué canal de la consola aparece."
      : "Se puede seguir con dos, o darle a cada cosa su canal.";
  }
  return on
    ? `No se ve la consola. ${plug} Mientras tanto sale todo por dos, como con el cable.`
    : `Alcanza para mandar el click de un lado y la banda del otro. Para tener más: ${plug[0]?.toLowerCase()}${plug.slice(1)}`;
}

interface SpreadProps {
  outputs: number;
  sounding: string | null;
  onTry: (id: string, route: Route) => void;
  onSaved: () => void;
}

function Spread({ outputs, sounding, onTry, onSaved }: SpreadProps) {
  const route = savedRoutes(outputs);
  const rows = FAMILIES.map((family) => ({ ...family, route: route(family.id) }));
  const taken = new Set(
    rows.filter(({ id }) => isGuide(id)).flatMap(({ route: { left, right } }) => [left, right]),
  );
  const mixed = rows.filter(
    ({ id, route: { left, right } }) => !isGuide(id) && (taken.has(left) || taken.has(right)),
  );
  return (
    <section aria-label="Por dónde sale cada cosa" className="space-y-3">
      <MixedUp names={mixed.map(({ name }) => name)} />
      <OutputRows
        rows={rows}
        outputs={outputs}
        taken={codeChannel(outputs)}
        sounding={sounding}
        onTry={onTry}
        onChange={(id, next) => {
          saveRoutes(outputs, id, next);
          onSaved();
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <button
          type="button"
          onClick={() => {
            saveRoutes(outputs);
            onSaved();
          }}
          className="inline-flex min-h-11 items-center gap-2 text-soft"
        >
          <RotateCcw aria-hidden className="size-4.5" />
          Repartir como al principio
        </button>
        <p className="text-sm text-soft text-pretty">
          Para separar las pistas de una familia, abrí la canción y entrá a «Mezcla».
        </p>
      </div>
    </section>
  );
}
