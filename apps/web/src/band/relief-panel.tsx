import { LifeBuoy } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button } from "../ui/button";
import { PANEL } from "../ui/page";
import { lastAddress, readCode, readHost } from "./address";
import type { useRelief } from "./use-relief";

const FIELD =
  "mt-2 block h-13 w-full rounded-xl bg-deep px-4 font-mono text-lg font-medium text-ink inset-ring inset-ring-line select-text placeholder:text-soft/50";

interface ReliefPanelProps extends ReturnType<typeof useRelief> {
  /** Está sonando algo: mientras, no se puede. */
  busy: boolean;
  onDone: () => void;
}

/** Que este equipo quede de respaldo de otro, o que deje de serlo. */
export function ReliefPanel({ relief, follow, unfollow, busy, onDone }: ReliefPanelProps) {
  const [last] = useState(lastAddress);
  const [address, setAddress] = useState(last.host);
  const [code, setCode] = useState(last.code);
  const host = readHost(address);
  const ready = host !== null && /^\d{4}$/.test(code) && !busy;
  const out = relief?.follower.link;
  const following = relief && out !== "refused" && out !== "moved";
  const enter = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    follow({ host, code });
    onDone();
  };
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
        <form onSubmit={enter} className="mt-4 grid gap-4">
          {out === "refused" && (
            <p role="alert" data-tone="careful" className="text-bright text-pretty">
              Ese código no es, o lo cambiaron. Fijate cuál muestra ahora el otro equipo.
            </p>
          )}
          <label className="block text-[0.9375rem] text-soft">
            La dirección que muestra el otro equipo
            <input
              inputMode="url"
              autoCapitalize="off"
              autoComplete="off"
              spellCheck={false}
              placeholder="192.168.0.12:7070"
              maxLength={60}
              value={address}
              onChange={({ target }) => {
                setAddress(target.value);
                setCode((now) => readCode(target.value) ?? now);
              }}
              className={FIELD}
            />
          </label>
          <label className="block text-[0.9375rem] text-soft">
            Su código
            <input
              inputMode="numeric"
              autoComplete="off"
              enterKeyHint="go"
              placeholder="0000"
              maxLength={4}
              value={code}
              onChange={({ target }) => setCode(target.value.replace(/\D/g, ""))}
              className={`${FIELD} tracking-[0.2em]`}
            />
          </label>
          <Button type="submit" disabled={!ready} className="min-h-12! text-base!">
            Seguir a ese equipo
          </Button>
          {busy && <p className="text-sm text-soft">Primero pará la música acá.</p>}
        </form>
      )}
    </section>
  );
}
