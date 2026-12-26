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
      className="mt-2 flex max-w-sm gap-1.5 text-[0.8125rem] leading-snug text-soft"
    >
      <Icon aria-hidden className="mt-px size-4 shrink-0 text-bright" />
      {text}
    </p>
  );
}

/** Aparece solo donde la app se puede instalar con un botón. */
export function Install() {
  const install = useInstall();
  return (
    install && (
      <Button icon={Download} onClick={install} className="shrink-0">
        Instalar
      </Button>
    )
  );
}
