import { ArrowLeft, Mic, MicOff, SkipForward, Undo2 } from "lucide-react";
import { useRef } from "react";
import { useHeldWorkshop } from "../song/workshop";
import { Button } from "../ui/button";
import { PANEL, Page } from "../ui/page";
import { shell } from "../ui/shell";
import { useWakeLock } from "../ui/use-wake-lock";
import type { Wording } from "./names";
import { type Hint, type Recorder, useRecorder } from "./use-recorder";

const HINTS: Record<Hint, string> = {
  silent: "No se oye nada. Hablá más cerca del micrófono.",
  noisy: "Hay mucho ruido alrededor. Decila de nuevo, más cerca del micrófono.",
  long: "Se oyó más que eso. Decí solo esta, y esperá un momento.",
};

const PROBLEMS: Record<NonNullable<Recorder["problem"]>, string> = {
  refused: shell
    ? "Falta el permiso para usar el micrófono. Se lo da en los ajustes del celular: Aplicaciones, WorshipFlow, Permisos."
    : "El navegador no tiene permiso para usar el micrófono. Dáselo en sus ajustes, y probá de nuevo.",
  missing: "Este equipo no tiene micrófono.",
  busy: "El micrófono se cortó, o lo está usando otra app. Probá de nuevo.",
  unable: "Este navegador no deja usar el micrófono.",
  full: "No se pudo guardar: este equipo no tiene lugar.",
};

const PLACE = "grabar la voz";

interface RecorderScreenProps {
  words: readonly Wording[];
  onClose: () => void;
  onRetry: () => void;
}

/** Pide las palabras de a una, en grande. Se dicen seguidas, sin tocar nada. */
export function RecorderScreen({ words, onClose, onRetry }: RecorderScreenProps) {
  const meter = useRef<HTMLDivElement>(null);
  const { step, at, hint, hearing, problem, go } = useRecorder(words, onClose, (level) => {
    if (meter.current) meter.current.style.transform = `scaleX(${level.toFixed(3)})`;
  });
  useWakeLock(true);
  useHeldWorkshop(true);
  const word = words[Math.min(at, words.length - 1)] as Wording;
  const back = (
    <button
      type="button"
      onClick={onClose}
      className="-ml-3 inline-flex min-h-12 items-center gap-2 rounded-xl px-3 text-soft transition hover:text-ink"
    >
      <ArrowLeft aria-hidden className="size-5" />
      Terminar
    </button>
  );
  if (problem) {
    return (
      <Page back={back} place={PLACE}>
        <section className={`${PANEL} space-y-5`}>
          <MicOff aria-hidden className="size-10" />
          <p role="alert" className="max-w-prose text-lg text-pretty">
            {PROBLEMS[problem]}
          </p>
          {problem !== "unable" && (
            <Button main onClick={onRetry}>
              Probar de nuevo
            </Button>
          )}
        </section>
      </Page>
    );
  }
  const status =
    step === "opening"
      ? "Preparando el micrófono"
      : hearing
        ? "Te estoy escuchando"
        : "Decila cuando quieras";
  return (
    <Page back={back} place={PLACE}>
      <section
        aria-label="Grabando"
        className={`${PANEL} flex grow flex-col items-center justify-center gap-6 text-center flat:gap-2.5 flat:py-2`}
      >
        <p className="font-mono text-soft">{`${at + 1} de ${words.length}`}</p>
        <h1
          aria-live="assertive"
          className="max-w-full text-6xl leading-none font-bold tracking-[-0.035em] text-balance break-words sm:text-8xl flat:text-5xl"
        >
          {word.name}
        </h1>
        <div className="flex items-center gap-3">
          <Mic aria-hidden className={`size-6 ${hearing ? "text-ink" : "text-soft"}`} />
          <div aria-hidden className="h-2 w-48 overflow-hidden rounded-full bg-raised sm:w-72">
            <div
              ref={meter}
              className="h-full origin-left rounded-full bg-ink"
              style={{ transform: "scaleX(0)" }}
            />
          </div>
        </div>
        {/* Con alto para dos renglones: al cambiar el texto no se mueve nada. */}
        <p
          role="status"
          data-tone={hint ? "careful" : undefined}
          className={`min-h-[3lh] max-w-md text-lg text-pretty sm:min-h-[2lh] flat:min-h-[1lh] flat:text-base ${hint ? "text-bright" : "text-soft"}`}
        >
          {hint ? HINTS[hint] : status}
        </p>
      </section>
      <div className="grid grid-cols-2 gap-3">
        <Button icon={Undo2} disabled={at === 0} onClick={() => go(at - 1)}>
          La anterior
        </Button>
        <Button icon={SkipForward} onClick={() => go(at + 1)}>
          Saltear
        </Button>
      </div>
    </Page>
  );
}
