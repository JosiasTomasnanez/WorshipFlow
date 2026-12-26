import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { bars } from "../song/grid";
import { drawing, type Outlines, type Recording, startOf, toSong, WAVE } from "../song/recording";
import { toneOf } from "../song/tone";
import { type Bounds, boundsOf, foundBounds, leftOut, reach, trimmed } from "../song/trim";
import { Button } from "../ui/button";
import { Segments } from "../ui/segments";
import { Sheet } from "../ui/sheet";
import { minutes } from "../ui/time";
import { SMALL } from "./card";
import { Hear } from "./hear";
import { type Piece, Trimmer } from "./trimmer";
import type { Listen } from "./use-listen";
import type { Edit } from "./use-recording";

/** Compases que se escuchan antes del final, para oír cómo se llega. */
const LEAD_IN = 2;

/** Cómo se llama lo que suena con cada botón. */
const START = "principio";
const END = "final";

interface EndsSheetProps {
  recording: Recording;
  outlines: Outlines;
  edit: Edit;
  listen: Listen;
  onClose: () => void;
}

/** Dónde empieza y dónde termina la canción. Lo que queda afuera sigue en los archivos. */
export function EndsSheet({ recording, outlines, edit, listen, onClose }: EndsSheetProps) {
  // Se recorta siempre desde como estaba al entrar: al ir y volver no se pierde ninguna parte.
  const [before] = useState(recording);
  const { whole, starts, pieces } = useMemo(() => wholeOf(before, outlines), [before, outlines]);
  const now = boundsOf(recording);
  /** Por dónde va la punta que se está arrastrando. */
  const [dragged, setDragged] = useState<Bounds | null>(null);
  const bounds = dragged ?? now;
  const slowly = recording.ends?.slowly ?? false;

  const hearStart = (own: Recording) =>
    listen.from((toSong(own).timeline.cuts[0]?.from ?? 0) / own.sampleRate, START);
  const hearEnd = (own: Recording) =>
    listen.from(startOf(own, Math.max(0, own.bars - LEAD_IN)), END);

  const change = (next: Bounds, fading = slowly) => {
    const news = trimmed(before, next, fading, outlines);
    edit((latest) => ({ ...latest, ...news }));
    // Si se la estaba escuchando, se oye enseguida cómo quedó.
    const own = { ...recording, ...news };
    if (listen.playing === START && next.from !== now.from) hearStart(own);
    else if (listen.playing === END && (next.to !== now.to || fading !== slowly)) hearEnd(own);
  };
  const step = (label: string, next: Bounds) => ({
    label,
    go: next.from < whole.from || next.to > whole.to || next.from >= next.to ? null : next,
  });

  const position = () => {
    const seconds = listen.seconds();
    const bar = Math.max(
      0,
      starts.findLastIndex((start) => start <= seconds),
    );
    const [start = 0, end = start + 1] = starts.slice(bar);
    return (
      (bar + Math.min(1, Math.max(0, (seconds - start) / (end - start)))) / (starts.length - 1)
    );
  };

  const found = foundBounds(before);
  const byHand = bounds.from !== found.from || bounds.to !== found.to;
  const short = bounds.to < found.to;
  const names = new Set(leftOut(before, bounds).map(({ name }) => name));
  const [first, last] = [bounds.from, bounds.to].map((bar) => starts[bar - whole.from] ?? 0) as [
    number,
    number,
  ];
  return (
    <Sheet
      title="Principio y final"
      detail="Arrastrá las puntas, o correlas de a un compás. Lo que queda afuera no se borra."
      onClose={() => {
        listen.rewind();
        onClose();
      }}
    >
      {(close) => (
        <div className="space-y-5">
          <Trimmer
            whole={whole}
            pieces={pieces}
            bounds={bounds}
            position={listen.playing === START || listen.playing === END ? position : null}
            onDrag={setDragged}
            onTrim={change}
          />
          <Edge
            title="Empieza en"
            seconds={first}
            steps={[
              step("Empezar un compás antes", { ...now, from: now.from - 1 }),
              step("Empezar un compás después", { ...now, from: now.from + 1 }),
            ]}
            onStep={change}
          >
            <Hear
              name={START}
              label="Escuchar cómo empieza"
              listen={listen}
              onPlay={() => hearStart(recording)}
            />
          </Edge>
          <Edge
            title="Termina en"
            seconds={last}
            steps={[
              step("Terminar un compás antes", { ...now, to: now.to - 1 }),
              step("Terminar un compás después", { ...now, to: now.to + 1 }),
            ]}
            onStep={change}
          >
            <Hear
              name={END}
              label="Escuchar cómo termina"
              listen={listen}
              onPlay={() => hearEnd(recording)}
            />
          </Edge>
          {/* Está siempre: si apareciera de golpe, en un celu los botones se correrían bajo el dedo. */}
          <fieldset disabled={!short} className="transition-opacity disabled:opacity-45">
            <legend className="mb-2 text-soft">
              {short ? "Como la banda sigue, terminar:" : "Termina como se grabó."}
            </legend>
            <Segments
              label="Cómo termina"
              options={[
                { value: "hit", name: "Con un golpe" },
                { value: "slowly", name: "De a poco" },
              ]}
              value={slowly ? "slowly" : "hit"}
              onChange={(value) => change(now, value === "slowly")}
            />
          </fieldset>
          <p role="status" className="min-h-11 leading-snug text-soft">
            {listen.problem ?? (
              <span className="line-clamp-2">
                {`Dura ${minutes(last - first)}.${names.size > 0 ? ` Queda afuera: ${[...names].join(", ")}.` : ""}`}
              </span>
            )}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button
              icon={RotateCcw}
              className={SMALL}
              disabled={!byHand}
              onClick={() => change(found, false)}
            >
              Automático
            </Button>
            <Button main className={SMALL} onClick={close}>
              Listo
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

/** Los archivos de punta a punta: dónde empieza cada compás, y el dibujo repartido en las partes. */
function wholeOf(recording: Recording, outlines: Outlines) {
  const { tempo, tracks, parts, first } = recording;
  const whole = reach(recording);
  const count = whole.to - whole.from;
  const wave = drawing(tracks, outlines, tempo, { first: whole.from, bars: count, pickup: 0 });
  const pieces = parts.map((part, index): Piece => {
    // Lo que se sume en una punta va a ser de la parte que está al lado.
    const from = index === 0 ? 0 : first + (parts[index]?.bar ?? 0) - whole.from;
    const next = parts[index + 1];
    const to = next ? first + next.bar - whole.from : count;
    return { tone: toneOf(part), bars: to - from, wave: wave.slice(from * WAVE, to * WAVE) };
  });
  return { whole, starts: bars(tempo, whole.from, count + 1).map(([one = 0]) => one), pieces };
}

interface EdgeProps {
  title: string;
  /** En qué momento de los archivos cae. */
  seconds: number;
  /** Un compás antes y uno después. Sin destino, ya se llegó a la punta. */
  steps: readonly { label: string; go: Bounds | null }[];
  onStep: (bounds: Bounds) => void;
  children: ReactNode;
}

const Edge = ({ title, seconds, steps, onStep, children }: EdgeProps) => (
  <div className="flex items-center gap-2">
    <p className="min-w-0 flex-1">
      <span className="block text-soft">{title}</span>
      <span className="font-mono text-3xl leading-none font-semibold tracking-tighter">
        {minutes(Math.max(0, seconds))}
      </span>
    </p>
    {children}
    {steps.map(({ label, go }, index) => {
      const Icon = index === 0 ? ChevronLeft : ChevronRight;
      return (
        <Button
          key={label}
          aria-label={label}
          disabled={!go}
          className={`${SMALL} px-3!`}
          onClick={() => go && onStep(go)}
        >
          <Icon aria-hidden className="size-5" />
        </Button>
      );
    })}
  </div>
);
