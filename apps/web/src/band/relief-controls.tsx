import { LifeBuoy, RotateCw } from "lucide-react";
import { LiveButton } from "../live/live-button";
import type { View } from "../live/look";
import type { Loading } from "../live/opened";
import type { Stage } from "../live/stage";
import type { Relief } from "./relief";

interface ReliefControlsProps {
  relief: Relief;
  /** Por dónde va el otro. `null` si no tienen la misma canción. */
  theirs: View | null;
  stage: Stage | null;
  loading: Loading | null;
  problem: string | null;
  open: () => void;
}

/** Lo único que hace un equipo de respaldo: entrar. Y arriba, si puede. */
export function ReliefControls(props: ReliefControlsProps) {
  const { relief, stage, loading, problem, open } = props;
  const { link, song } = relief.follower;
  const lost = link !== "in";
  const { title, detail, careful } = news(props);
  return (
    <div className="flex min-h-0 flex-col gap-2 [grid-area:controls] desk:flex-row desk:gap-3">
      <div
        role="status"
        data-tone={careful ? "careful" : undefined}
        className={`flex min-h-0 min-w-0 flex-1 flex-col justify-center overflow-hidden rounded-2xl px-5 leading-tight inset-ring tight:px-4 ${careful ? "bg-bright/16 text-bright inset-ring-bright" : "bg-deep text-ink inset-ring-line"}`}
      >
        <p className="text-lg leading-tight font-semibold text-pretty tight:text-base tight:leading-tight">
          {title}
        </p>
        {detail && (
          <p
            className={`mt-1 text-[0.9375rem] text-pretty tight:mt-0.5 tight:text-sm tight:leading-tight ${careful ? "" : "text-soft"}`}
          >
            {detail}
          </p>
        )}
      </div>
      {problem && !stage ? (
        <LiveButton
          wide
          lit
          icon={RotateCw}
          name="Cargar de nuevo"
          className="min-h-0 flex-1"
          onPress={open}
        />
      ) : (
        <LiveButton
          wide
          icon={LifeBuoy}
          name={relief.taking ? "Entrando…" : "Tomar la posta"}
          lit={(lost && song !== null) || relief.taking}
          disabled={!stage || loading !== null || link === "joining"}
          className="min-h-0 flex-1"
          onPress={() => relief.take()}
        />
      )}
    </div>
  );
}

interface News {
  title: string;
  detail?: string;
  careful?: boolean;
}

/** Cortas: en un celu chico entran un renglón y otro más finito. */
function news({ relief, theirs, stage, loading, problem }: ReliefControlsProps): News {
  const { link, song, turn, you } = relief.follower;
  if (relief.taking) return { title: "Entra en el compás que viene" };
  if (problem && !stage) return { title: "No se pudo cargar", detail: problem, careful: true };
  if (link === "joining") {
    return {
      title: "Buscando al otro equipo…",
      detail: "En el mismo wifi. Si te pide permiso, dalo.",
    };
  }
  if (link === "refused" || link === "moved") {
    return { title: "Cambió el código", detail: "Ponelo de nuevo en «Banda».", careful: true };
  }
  if (link === "lost") {
    const title = "Se cortó con el otro equipo";
    if (!theirs) return { title, detail: "Vuelve a probar solo.", careful: true };
    return { title, detail: "Si sigue sonando, no hagas nada.", careful: true };
  }
  if (!song || !turn) return { title: "Esperando al otro equipo", detail: "Sin canción abierta." };
  if (loading || !stage) return { title: "Preparando la canción…" };
  if (!theirs) {
    return {
      title: "No es la misma canción",
      detail: "O cambia el tono o el orden.",
      careful: true,
    };
  }
  // Si no lo puede callar, van a sonar los dos.
  const detail = you.may
    ? "Sigue en silencio al otro equipo."
    : "Si entrás, bajá al otro en la consola.";
  return { title: "Listo para entrar", detail };
}
