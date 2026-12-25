import { Check, Download, Share } from "lucide-react";
import { useEffect, useState } from "react";
import { explain } from "../audio/explain";
import { useHeldWorkshop } from "../song/workshop";
import { Button } from "../ui/button";
import { isApple } from "../ui/device";
import { type Saved, saveFile } from "../ui/save-file";
import { shell } from "../ui/shell";
import { sizeText } from "../ui/size-text";
import { useWakeLock } from "../ui/use-wake-lock";
import { CopyError } from "./format";

export type Make = (options: {
  onProgress(part: number): void;
  signal: AbortSignal;
}) => Promise<File>;

type State =
  | { step: "making"; part: number }
  | { step: "failed"; problem: string }
  | { step: "ready" | "saving"; file: File; part: number; saved?: Saved };

const apple = isApple(navigator.userAgent, navigator.maxTouchPoints);
/** Ahí un archivo no se baja: se elige a dónde mandarlo. */
export const sends = apple && !shell;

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

/** Arma el archivo apenas se abre: cuando toquen el botón ya tiene que estar, o el navegador no lo deja guardar. */
export function useCarry(make: Make, onSaved?: () => void) {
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

  const save = async () => {
    if (state.step !== "ready") return;
    const { file } = state;
    setState({ step: "saving", file, part: 0 });
    const saved = await saveFile(file, (part) => setState({ step: "saving", file, part }));
    setState({ step: "ready", file, part: 0, saved });
    if (saved === "sent") onSaved?.();
  };
  const saved = state.step === "ready" ? state.saved : undefined;
  return { state, busy, saved, save };
}

interface CarryButtonProps {
  carry: ReturnType<typeof useCarry>;
  /** Cómo se llama lo que se guarda, si son varios. */
  name?: string;
}

/** El botón que lo guarda, y cómo va. */
export function CarryButton({ carry, name = "el archivo" }: CarryButtonProps) {
  const { state, busy, saved, save } = carry;
  const percent = (part: number) => `${Math.floor(part * 100)} %`;
  return (
    <>
      {state.step === "failed" ? (
        <p role="alert" data-tone="no" className="text-bright">
          {state.problem}
        </p>
      ) : (
        <Button
          main
          icon={sends ? Share : Download}
          disabled={busy}
          onClick={save}
          className="w-full tabular-nums"
        >
          {state.step === "making"
            ? `Preparando ${percent(state.part)}`
            : state.step === "saving"
              ? shell
                ? `Guardando ${percent(state.part)}`
                : "Guardando"
              : `Guardar ${name}, ${sizeText(state.file.size)}`}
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
    </>
  );
}
