import {
  CircleAlert,
  CircleCheck,
  CircleX,
  Ear,
  Lightbulb,
  LockKeyhole,
  type LucideIcon,
  Play,
  RotateCcw,
  Share2,
} from "lucide-react";
import { type ReactNode, useCallback, useState } from "react";
import { BackLink } from "../ui/back-link";
import { Button } from "../ui/button";
import { shell } from "../ui/shell";
import { StemMeters } from "../ui/stem-meters";
import { useWakeLock } from "../ui/use-wake-lock";
import { EarTest } from "./ear-test";
import { LockTest } from "./lock-test";
import type { Measurements } from "./measure";
import { report } from "./report";
import { JUMPS, song, useCheck } from "./use-check";
import { type Finding, judge, missing } from "./verdict";

const ICONS: Record<Finding["level"], LucideIcon> = {
  ready: CircleCheck,
  careful: CircleAlert,
  no: CircleX,
  tip: Lightbulb,
};

const Page = ({ tone, children }: { tone?: string; children: ReactNode }) => (
  <main data-tone={tone} className="min-h-dvh bg-ground text-ink">
    <div className="screen-pad mx-auto flex min-h-dvh max-w-3xl flex-col gap-6 flat:gap-3">
      <BackLink />
      {children}
    </div>
  </main>
);

/** Con `arrived`, quien la usa con la voz del celu se entera de que cambió la pantalla. */
const Title = ({ children, arrived }: { children: ReactNode; arrived?: boolean }) => (
  <h1
    ref={(title) => {
      if (arrived) title?.focus();
    }}
    tabIndex={-1}
    className="text-4xl leading-[1.05] font-bold tracking-[-0.035em] text-balance outline-none sm:text-5xl flat:text-3xl"
  >
    {children}
  </h1>
);

function Finds({ findings }: { findings: readonly Finding[] }) {
  return (
    <ul className="grid gap-5 rounded-[1.125rem] bg-deep p-4 inset-ring inset-ring-line sm:p-6">
      {findings.map(({ level, title, advice }) => {
        const Icon = ICONS[level];
        return (
          <li key={title} data-tone={level} className="grid grid-cols-[1.75rem_1fr] gap-3">
            <Icon aria-hidden className="mt-0.5 size-6 text-bright" />
            <div>
              <h2 className="text-lg font-semibold">{title}</h2>
              <p className="max-w-prose text-soft">{advice}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function CheckScreen() {
  const { environment, state, start, amend, player } = useCheck();
  const { step } = state;
  const running = step === "preparing" || step === "steady" || step === "jumping";
  useWakeLock(running);

  if (step === "done") {
    return <Result results={state.results} player={player} amend={amend} again={start} />;
  }

  if (running) {
    const titles = {
      preparing: "Armando una canción de ejemplo",
      steady: "Tocando 16 pistas a la vez",
      jumping: "Saltando de una parte a otra",
    };
    const notes = {
      preparing: "Cada instrumento se genera acá mismo, no se descarga nada.",
      steady: "Escuchá con atención: no tendría que haber ningún corte.",
      jumping: "Cada salto tiene que caer justo en el golpe.",
    };
    const total = step === "preparing" ? song.stems.length : JUMPS;
    const done = "done" in state ? state.done : 0;
    return (
      <Page>
        <div aria-live="polite">
          <Title>{titles[step]}</Title>
          <p className="mt-3 text-lg text-soft">{notes[step]}</p>
        </div>
        <div className="rounded-[1.125rem] bg-deep p-4 inset-ring inset-ring-line sm:p-6">
          <StemMeters
            stems={song.stems}
            level={(stem) =>
              step === "preparing" ? Number(stem < done) : (player.current?.stemLevel(stem) ?? 0)
            }
          />
        </div>
        <p className="text-soft tabular-nums">
          {step === "steady"
            ? "Faltan unos segundos"
            : `${step === "preparing" ? "Instrumento" : "Salto"} ${Math.min(done + 1, total)} de ${total}`}
        </p>
      </Page>
    );
  }

  const obstacle = environment && missing(environment);
  if (obstacle || step === "failed") {
    return (
      <Page tone="no">
        <Title arrived>
          {obstacle ? "Acá no se puede tocar" : "No se pudo completar la prueba"}
        </Title>
        {obstacle ? (
          <Finds findings={[obstacle]} />
        ) : (
          <p className="max-w-prose text-lg text-soft">{step === "failed" && state.message}</p>
        )}
        {!obstacle && (
          <Button main icon={RotateCcw} onClick={start} className="self-start">
            Probar de nuevo
          </Button>
        )}
      </Page>
    );
  }

  return (
    <Page>
      <Title>¿Este equipo sirve para tocar en vivo?</Title>
      <div className="max-w-prose space-y-3 text-lg text-soft flat:max-w-none flat:space-y-1.5 flat:text-base">
        <p>
          Toca 16 instrumentos a la vez, salta de una parte a otra y mide si se corta. Dura cerca de
          un minuto y suena.
        </p>
        <p>
          Conectalo como lo usan en la iglesia, con el cable a la consola o con auriculares, y cerrá
          las demás apps.
        </p>
      </div>
      <Button main icon={Play} disabled={!environment} onClick={start} className="self-start">
        Empezar la prueba
      </Button>
    </Page>
  );
}

interface ResultProps {
  results: Measurements;
  player: ReturnType<typeof useCheck>["player"];
  amend: ReturnType<typeof useCheck>["amend"];
  again: () => void;
}

function Result({ results, player, amend, again }: ResultProps) {
  const [extra, setExtra] = useState<"ears" | "lock" | null>(null);
  const [shared, setShared] = useState<"copied" | "manual" | null>(null);
  const verdict = judge(results);
  const text = report(verdict, results);
  const Icon = ICONS[verdict.level];
  const handheld = matchMedia("(pointer: coarse)").matches;

  const onLock = useCallback(
    (locked: number) => {
      amend({ locked });
      setExtra(null);
    },
    [amend],
  );

  const share = async () => {
    try {
      if (shell) shell.share(text);
      else if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        setShared("copied");
      }
    } catch (error) {
      // Si la persona cerró el menú no hace falta decir nada.
      if ((error as DOMException).name !== "AbortError") setShared("manual");
    }
  };

  return (
    <Page tone={verdict.level}>
      <div>
        <Icon aria-hidden className="mb-4 size-14 text-bright flat:mb-2 flat:size-9" />
        <Title arrived>{verdict.headline}</Title>
        <p className="mt-3 text-lg text-soft">
          {results.steady.dropouts + results.jumping.dropouts === 0 &&
          results.steady.lost + results.jumping.lost === 0
            ? `Tocó ${results.stems} pistas a la vez y saltó ${results.jumps.length} veces sin ningún corte.`
            : `Tocó ${results.stems} pistas a la vez, con algún corte.`}
        </p>
      </div>

      {verdict.findings.length > 0 && <Finds findings={verdict.findings} />}

      {extra === "ears" && player.current && (
        <EarTest
          player={player.current}
          onDone={(ears) => {
            amend({ ears });
            setExtra(null);
          }}
        />
      )}
      {extra === "lock" && player.current && <LockTest player={player.current} onDone={onLock} />}

      {!extra && (
        <div className="grid gap-3 sm:flex sm:flex-wrap">
          {results.ears === undefined && (
            <Button icon={Ear} main onClick={() => setExtra("ears")}>
              Probar izquierda y derecha
            </Button>
          )}
          {results.locked === undefined && handheld && (
            <Button icon={LockKeyhole} onClick={() => setExtra("lock")}>
              Probar con la pantalla bloqueada
            </Button>
          )}
          <Button icon={Share2} onClick={share}>
            {shared === "copied" ? "Copiado" : "Compartir el resultado"}
          </Button>
          <Button icon={RotateCcw} onClick={again}>
            Repetir la prueba
          </Button>
        </div>
      )}

      <details open={shared === "manual"} className="text-sm text-soft">
        <summary className="min-h-11 cursor-pointer py-2.5">Ver todas las mediciones</summary>
        <pre className="font-sans whitespace-pre-wrap select-text">{text}</pre>
      </details>
    </Page>
  );
}
