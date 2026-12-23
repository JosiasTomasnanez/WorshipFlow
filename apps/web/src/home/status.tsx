import { CircleCheck, CloudDownload, CloudOff, Download } from "lucide-react";
import { Button } from "../ui/button";
import { useInstall } from "../ui/install";
import { useOffline } from "../ui/offline";

const OFFLINE = {
  yes: { icon: CircleCheck, tone: "ready", text: "Ya funciona sin internet" },
  saving: { icon: CloudDownload, tone: "base", text: "Guardándose para usar sin internet…" },
  no: {
    icon: CloudOff,
    tone: "careful",
    text: "Falta guardarla para usar sin internet. Con conexión, se guarda sola.",
  },
} as const;

/** Si se va a poder abrir el domingo, aunque no haya internet. */
export function SavedOffline() {
  const { icon: Icon, tone, text } = OFFLINE[useOffline()];
  return (
    <p
      role="status"
      data-tone={tone}
      className="mt-3 flex max-w-md gap-2 text-[0.9375rem] leading-snug text-soft flat:mt-2"
    >
      <Icon aria-hidden className="size-5 shrink-0 text-bright" />
      {text}
    </p>
  );
}

/** Aparece solo donde la app se puede instalar con un botón. */
export function Install() {
  const install = useInstall();
  return (
    install && (
      <Button
        icon={Download}
        onClick={install}
        className="mt-5 flat:mt-3 flat:min-h-11 flat:py-2 flat:text-base"
      >
        Instalar en este equipo
      </Button>
    )
  );
}
