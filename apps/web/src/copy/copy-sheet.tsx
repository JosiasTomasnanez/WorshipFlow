import { Check, Download, Share } from "lucide-react";
import { useEffect, useState } from "react";
import { explain } from "../audio/explain";
import { useHeldWorkshop } from "../song/workshop";
import { Button } from "../ui/button";
import { isApple } from "../ui/device";
import { type Saved, saveFile } from "../ui/save-file";
import { Sheet } from "../ui/sheet";
import { shell } from "../ui/shell";
import { useWakeLock } from "../ui/use-wake-lock";
import { CopyError } from "./format";

interface CopySheetProps {
  title: string;
  /** Qué lleva el archivo. */
  detail: string;
  make: (options: { onProgress(part: number): void; signal: AbortSignal }) => Promise<File>;
  onClose: () => void;
}

type State =
  | { step: "making"; part: number }
  | { step: "failed"; problem: string }
  | { step: "ready" | "saving"; file: File; part: number; saved?: Saved };

const apple = isApple(navigator.userAgent, navigator.maxTouchPoints);

const SAVED: Record<Saved, string> = {
  sent: shell
    ? "Listo, quedó guardado donde elegiste."
    : apple
      ? "Listo."
      : "Va a aparecer en las descargas de este equipo.",
  left: "No se guardó: no elegiste dónde.",
  failed: "No se pudo guardar. Fijate si hay lugar donde lo querés dejar, y probá de nuevo.",
};

const failure = (error: unknown) =>
  error instanceof CopyError
    ? "No se pudo armar el archivo con esta canción. Contanos cuál es, para arreglarlo."
    : explain(error);

const size = (bytes: number) => `${Math.max(1, Math.round(bytes / 1e6))} MB`;

/** Arma el archivo apenas se abre: cuando toquen el botón ya tiene que estar, o el navegador no lo deja guardar. */
export function CopySheet({ title, detail, make, onClose }: CopySheetProps) {
  const [state, setState] = useState<State>({ step: "making", part: 0 });
  const busy = state.step === "making" || state.step === "saving";
  useWakeLock(busy);
  useHeldWorkshop(busy);
  // biome-ignore lint/correctness/useExhaustiveDependencies: se arma una sola vez, con lo que había al abrir.
  useEffect(() => {
    const leaving = new AbortController();
    const { signal } = leaving;
    const show = (next: State) => {
      if (!signal.aborted) setState(next);
    };
    make({ onProgress: (part) => show({ step: "making", part }), signal }).then(
      (file) => show({ step: "ready", file, part: 0 }),
      (error) => show({ step: "failed", problem: failure(error) }),
    );
    return () => leaving.abort();
  }, []);

  const save = async (file: File) => {
    setState({ step: "saving", file, part: 0 });
    const saved = await saveFile(file, (part) => setState({ step: "saving", file, part }));
    setState({ step: "ready", file, part: 0, saved });
  };
  const percent = (part: number) => `${Math.floor(part * 100)} %`;
  const saved = state.step === "ready" ? state.saved : undefined;
  return (
    <Sheet title={title} detail={detail} onClose={onClose}>
      {(close) => (
        <div className="space-y-6">
          <ol className="grid gap-3 leading-snug">
            <Step number={1}>
              {apple && !shell
                ? "Guardá el archivo, o mandalo por donde te quede cómodo."
                : "Guardá el archivo y pasalo al otro equipo: por WhatsApp, Drive o un cable."}
            </Step>
            <Step number={2}>
              Allá, abrí la app, entrá a «Cargar una canción» y elegí ese archivo, sin
              descomprimirlo. En la app de Android alcanza con tocarlo.
            </Step>
          </ol>
          {state.step === "failed" ? (
            <p role="alert" data-tone="no" className="text-bright">
              {state.problem}
            </p>
          ) : (
            <Button
              main
              icon={apple && !shell ? Share : Download}
              disabled={busy}
              onClick={() => state.step === "ready" && save(state.file)}
              className="w-full tabular-nums"
            >
              {state.step === "making"
                ? `Preparando ${percent(state.part)}`
                : state.step === "saving"
                  ? shell
                    ? `Guardando ${percent(state.part)}`
                    : "Guardando"
                  : `Guardar el archivo, ${size(state.file.size)}`}
            </Button>
          )}
          {saved && (
            <p
              role="status"
              data-tone={saved === "failed" ? "no" : undefined}
              className={`flex gap-3 leading-snug ${saved === "failed" ? "text-bright" : "text-soft"}`}
            >
              {saved === "sent" && <Check aria-hidden className="size-5 shrink-0 text-ink" />}
              {SAVED[saved]}
            </p>
          )}
          <p className="text-[0.9375rem] leading-snug text-soft">
            También sirve de respaldo: si a este equipo le pasa algo, con el archivo se recupera
            todo.
          </p>
          {(saved === "sent" || state.step === "failed") && (
            <Button onClick={close} className="w-full">
              Listo
            </Button>
          )}
        </div>
      )}
    </Sheet>
  );
}

const Step = ({ number, children }: { number: number; children: string }) => (
  <li className="flex gap-3">
    <span
      aria-hidden
      className="grid size-7 shrink-0 place-items-center rounded-full bg-white/8 text-sm font-bold"
    >
      {number}
    </span>
    <span className="pt-0.5">{children}</span>
  </li>
);
