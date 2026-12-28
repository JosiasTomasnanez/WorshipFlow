import { Mic } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { type Notation, spell } from "../song/chords";
import { Button } from "../ui/button";
import { recall, remember } from "../ui/memory";
import { Segments } from "../ui/segments";
import { type Mic as Listening, MicError, type MicProblem, openMic } from "../voice/mic";
import { Listener } from "./pitch";
import { CLOSE, type Instrument, nameOf, STRINGS, towards } from "./strings";

const PROBLEMS: Record<MicProblem, string> = {
  refused: "Falta el permiso para usar el micrófono. Se da en los ajustes del equipo, en esta app.",
  missing: "Este equipo no tiene micrófono, o está desconectado.",
  busy: "El micrófono lo está usando otra app. Cerrala y probá de nuevo.",
  unable: "Este navegador no deja usar el micrófono.",
};

/** Cuánto queda a la vista lo último, en milisegundos: una cuerda se apaga antes de que uno termine de mirar. */
const LINGER = 1500;
const KEY = "afinador";

const savedInstrument = (): Instrument => {
  const saved = recall(KEY);
  return typeof saved === "string" && Object.hasOwn(STRINGS, saved)
    ? (saved as Instrument)
    : "guitar";
};

/** Escucha una cuerda y dice cuánto le falta. Lo que oye no se guarda ni sale del equipo. */
export function Tuner({ notation }: { notation: Notation }) {
  const [instrument, setInstrument] = useState(savedInstrument);
  const [state, setState] = useState<"off" | "opening" | "on">("off");
  const [problem, setProblem] = useState<MicProblem | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  const mic = useRef<Listening | null>(null);
  const gone = useRef(false);

  const stop = (problem: MicProblem | null = null) => {
    mic.current?.close();
    mic.current = null;
    if (gone.current) return;
    setState("off");
    setHeight(null);
    setProblem(problem);
  };
  // Al irse, el micrófono se suelta.
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      mic.current?.close();
      mic.current = null;
    };
  }, []);
  useEffect(() => {
    if (height === null) return;
    const forget = setTimeout(() => setHeight(null), LINGER);
    return () => clearTimeout(forget);
  }, [height]);

  const start = () => {
    setState("opening");
    setProblem(null);
    let ear: Listener | null = null;
    openMic({
      // Lo que limpia el ruido de una voz se lleva también una nota larga.
      natural: true,
      onLost: () => stop("busy"),
      onSound(samples) {
        if (!mic.current || gone.current) return;
        ear ??= new Listener(mic.current.sampleRate);
        const heard = ear.hear(samples);
        if (heard) setHeight(heard);
      },
    }).then(
      (opened) => {
        if (gone.current) return opened.close();
        mic.current = opened;
        setState("on");
      },
      (error) => stop(error instanceof MicError ? error.problem : "busy"),
    );
  };

  const reading = height === null ? null : towards(height, instrument);
  const off = reading ? Math.max(-50, Math.min(50, reading.cents)) : 0;
  const done = reading !== null && Math.abs(reading.cents) <= CLOSE;
  const strings: readonly number[] | null = STRINGS[instrument];
  const says = !reading
    ? state === "on"
      ? "Tocá una cuerda sola, cerca del equipo."
      : ""
    : done
      ? "Afinada"
      : reading.cents < 0
        ? "Está baja: ajustala"
        : "Está alta: aflojala";
  return (
    <div data-tone={done ? "ready" : reading ? "careful" : undefined} className="grid gap-4">
      <Segments<Instrument>
        label="Qué se afina"
        options={[
          { value: "guitar", name: "Guitarra" },
          { value: "bass", name: "Bajo" },
          { value: "any", name: "Otro" },
        ]}
        value={instrument}
        onChange={(next) => {
          setInstrument(next);
          remember(KEY, next);
        }}
      />
      <div className="grid gap-5 rounded-[1.125rem] bg-deep px-4 py-6 inset-ring inset-ring-line">
        <p
          aria-live="polite"
          className={`h-24 text-center text-8xl leading-none font-bold tracking-tighter ${reading ? "text-bright" : "text-soft/40"}`}
        >
          {reading ? spell(nameOf(reading.key), notation) : "–"}
        </p>
        <div aria-hidden className="relative h-14 overflow-hidden rounded-xl bg-white/6">
          {/* Entre las dos rayas del medio está afinada. */}
          <span className="absolute inset-y-0 left-1/2 w-[10%] -translate-x-1/2 bg-[color-mix(in_oklab,var(--color-white)_9%,transparent)]" />
          <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-white/35" />
          {reading && (
            <span
              className="absolute inset-0 transition-[translate] duration-100"
              style={{ translate: `${off}% 0` }}
            >
              <span className="absolute inset-y-1.5 left-1/2 w-2 -translate-x-1/2 rounded-full bg-bright" />
            </span>
          )}
        </div>
        <p
          role="status"
          className={`h-7 text-center text-xl font-semibold ${reading ? "text-bright" : "text-base! font-normal text-soft"}`}
        >
          {says}
        </p>
        {strings && (
          <ul aria-label="Cuerdas" className="flex justify-center gap-2">
            {strings.map((key) => (
              <li
                key={key}
                aria-current={reading?.key === key || undefined}
                className="grid h-11 min-w-0 flex-1 place-items-center rounded-lg bg-white/6 text-lg font-semibold text-soft aria-[current]:bg-bright aria-[current]:text-dark"
              >
                {spell(nameOf(key), notation)}
              </li>
            ))}
          </ul>
        )}
      </div>
      {problem && (
        <p role="alert" data-tone="careful" className="text-bright text-pretty">
          {PROBLEMS[problem]}
        </p>
      )}
      {state === "on" ? (
        <Button onClick={() => stop()} className="w-full">
          Dejar de escuchar
        </Button>
      ) : (
        <Button main icon={Mic} disabled={state === "opening"} onClick={start} className="w-full">
          {state === "opening" ? "Un momento…" : "Empezar a afinar"}
        </Button>
      )}
    </div>
  );
}
