import { LifeBuoy } from "lucide-react";
import { Button } from "../ui/button";
import { PANEL } from "../ui/page";
import { JoinForm } from "./join-form";
import type { useRelief } from "./use-relief";

interface ReliefPanelProps extends ReturnType<typeof useRelief> {
  /** Está sonando algo: mientras, no se puede. */
  busy: boolean;
  onDone: () => void;
}

/** Que este equipo quede de respaldo de otro, o que deje de serlo. */
export function ReliefPanel({ relief, follow, unfollow, busy, onDone }: ReliefPanelProps) {
  const out = relief?.follower.link;
  const following = relief && out !== "refused" && out !== "moved";
  return (
    <section aria-label="Equipo de respaldo" className={PANEL}>
      <h2 className="flex items-center gap-2.5 text-xl font-bold tracking-tight">
        <LifeBuoy aria-hidden className="size-6 text-bright" />
        Equipo de respaldo
      </h2>
      <p className="mt-2 text-soft text-pretty">
        {following
          ? "Este equipo sigue en silencio al que dirige. Si el otro falla, tocá «Tomar la posta» y entra en el compás que viene."
          : "Por si falla el que dirige. Con las mismas canciones, este equipo lo sigue en silencio y puede entrar en el compás que viene. Va conectado a la consola por su propio cable."}
      </p>
      {following ? (
        <Button onClick={unfollow} className="mt-4 min-h-12! w-full text-base!">
          Dejar de seguir
        </Button>
      ) : (
        <div className="mt-4">
          <JoinForm
            busy={busy}
            problem={
              out === "refused"
                ? "Ese código no es, o lo cambiaron. Fijate cuál muestra ahora el otro equipo."
                : ""
            }
            onEnter={(address) => {
              follow(address);
              onDone();
            }}
          >
            Seguir a ese equipo
          </JoinForm>
          <p className="mt-4 text-sm text-soft text-pretty">
            {busy
              ? "Primero pará la música acá."
              : "Si acá faltan canciones, se traen por el wifi: en «Cargar», «De otro equipo por el wifi»."}
          </p>
        </div>
      )}
    </section>
  );
}
