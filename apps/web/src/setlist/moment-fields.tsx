import { Minus, Plus } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Notation } from "../song/chords";
import { ENDLESS, padded } from "../song/endless";
import { marked, steady } from "../song/grid";
import type { Moment } from "../song/setlist";
import { NoteGrid } from "../ui/note-grid";
import { Segments } from "../ui/segments";

const METERS = ["2/4", "3/4", "4/4", "6/8", "12/8"];
/** Más separados que esto, en milisegundos, no son dos golpes seguidos: se empezó de nuevo. */
const LOST = 2200;

const Labelled = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="space-y-2">
    <p className="text-[0.9375rem] text-soft">{name}</p>
    {children}
  </div>
);

interface MomentFieldsProps {
  value: Moment;
  notation: Notation;
  onChange: (moment: Moment) => void;
}

/** Qué suena en un momento sin canción. */
export function MomentFields({ value, notation, onChange }: MomentFieldsProps) {
  const { what, key, tempo, beatsPerBar, beatUnit } = value;
  return (
    <>
      <Segments
        label="Qué suena"
        options={ENDLESS.map(({ what, name }) => ({ value: what, name }))}
        value={what}
        onChange={(what) => onChange({ ...value, what })}
      />
      {padded({ endless: what }) && (
        <Labelled name="Tono del pad">
          <NoteGrid
            label="Tono del pad"
            value={key}
            notation={notation}
            onChoose={(key) => onChange({ ...value, key })}
          />
        </Labelled>
      )}
      {what !== "pad" && (
        <Labelled name="Tempo del click">
          <TempoField value={tempo} onChange={(tempo) => onChange({ ...value, tempo })} />
          <Segments
            label="Compás"
            options={METERS.map((name) => ({ value: name, name }))}
            value={`${beatsPerBar}/${beatUnit}`}
            onChange={(meter) => {
              const [beatsPerBar = 4, beatUnit = 4] = meter.split("/").map(Number);
              onChange({ ...value, beatsPerBar, beatUnit });
            }}
          />
        </Labelled>
      )}
    </>
  );
}

/** Se escribe, se ajusta de a uno o se marca con el dedo. */
function TempoField({ value, onChange }: { value: number; onChange: (tempo: number) => void }) {
  const [text, setText] = useState(`${value}`);
  const taps = useRef<number[]>([]);
  // Si cambió desde otro lado, y no es que todavía se lo está escribiendo.
  useEffect(() => setText((now) => (steady(Number(now)) === value ? now : `${value}`)), [value]);
  const tap = () => {
    const now = performance.now();
    if (now - (taps.current.at(-1) ?? now) > LOST) taps.current = [];
    taps.current.push(now);
    const pulse = marked(taps.current.map((time) => time / 1000));
    if (pulse) onChange(pulse);
  };
  const step = "key grid min-h-14 place-items-center rounded-xl";
  return (
    <div className="grid grid-cols-[3.5rem_1fr_3.5rem_1.5fr] gap-2">
      <button
        type="button"
        aria-label="Más lento"
        onClick={() => onChange(steady(value - 1))}
        className={step}
      >
        <Minus aria-hidden className="size-5" />
      </button>
      <input
        inputMode="numeric"
        aria-label="Golpes por minuto"
        value={text}
        maxLength={3}
        autoComplete="off"
        enterKeyHint="done"
        onChange={(event) => {
          const digits = event.target.value.replace(/\D/g, "");
          setText(digits);
          if (digits && steady(Number(digits)) === Number(digits)) onChange(Number(digits));
        }}
        onFocus={(event) => event.target.select()}
        onBlur={() => setText(`${value}`)}
        className="min-w-0 rounded-xl bg-deep text-center font-mono text-2xl font-semibold tracking-tighter inset-ring inset-ring-line select-text"
      />
      <button
        type="button"
        aria-label="Más rápido"
        onClick={() => onChange(steady(value + 1))}
        className={step}
      >
        <Plus aria-hidden className="size-5" />
      </button>
      <button
        type="button"
        // Al apoyar el dedo, y no al levantarlo: el tiempo es lo que se mide.
        onPointerDown={(event) => event.button === 0 && tap()}
        onClick={(event) => event.detail === 0 && tap()}
        className="key min-h-14 touch-none rounded-xl font-semibold tracking-tight active:brightness-150"
      >
        Marcarlo
      </button>
    </div>
  );
}
