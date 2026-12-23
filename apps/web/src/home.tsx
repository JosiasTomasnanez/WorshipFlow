import {
  ArrowRight,
  CircleCheck,
  CloudDownload,
  CloudOff,
  Download,
  Gauge,
  Info,
  Piano,
} from "lucide-react";
import { demoSong } from "./song/demo";
import { Button } from "./ui/button";
import { useInstall } from "./ui/install";
import { useOffline } from "./ui/offline";
import { Wave } from "./ui/wave";

const ENTRIES = [
  {
    href: "#pianista",
    tone: "chorus",
    icon: Piano,
    title: "Modo pianista",
    detail: "Pistas, letra y acordes para tocar. Por ahora, con un himno de ejemplo",
  },
  {
    href: "#prueba",
    tone: "verse",
    icon: Gauge,
    title: "Probar este equipo",
    detail: "En un minuto te dice si sirve para tocar en vivo",
  },
  {
    href: "#acerca",
    tone: "ending",
    icon: Info,
    title: "Acerca de",
    detail: "Qué es, licencia y agradecimientos",
  },
] as const;

/** Si se va a poder abrir el domingo, aunque no haya internet. */
const OFFLINE = {
  yes: { icon: CircleCheck, tone: "ready", text: "Ya funciona sin internet" },
  saving: { icon: CloudDownload, tone: "base", text: "Guardándose para usar sin internet…" },
  no: {
    icon: CloudOff,
    tone: "careful",
    text: "Falta guardarla para usar sin internet. Con conexión, se guarda sola.",
  },
} as const;

const { sections } = demoSong("full");

export function Home() {
  const install = useInstall();
  const { icon: Saved, tone, text } = OFFLINE[useOffline()];
  return (
    <main className="screen-pad mx-auto flex min-h-dvh max-w-5xl flex-col justify-center gap-7 sm:gap-[clamp(1.5rem,4.5dvh,2.5rem)] flat:grid flat:grid-cols-2 flat:content-center flat:items-center flat:gap-5">
      <div className="contents flat:grid flat:gap-4">
        <header>
          <h1 className="text-[2.75rem] leading-none font-bold tracking-[-0.045em] sm:text-7xl flat:text-[2.5rem]">
            WorshipFlow
          </h1>
          <p className="mt-3 max-w-md text-lg text-soft text-balance sm:text-xl flat:mt-2 flat:text-base flat:leading-snug">
            Pistas, click y letra para tocar en vivo. En cualquier equipo y sin internet.
          </p>
          <p
            role="status"
            data-tone={tone}
            className="mt-3 flex max-w-md gap-2 text-[0.9375rem] leading-snug text-soft flat:mt-2"
          >
            <Saved aria-hidden className="size-5 shrink-0 text-bright" />
            {text}
          </p>
          {install && (
            <Button
              icon={Download}
              onClick={install}
              className="mt-5 flat:mt-3 flat:min-h-11 flat:py-2 flat:text-base"
            >
              Instalar en este equipo
            </Button>
          )}
        </header>

        {/* El himno de ejemplo, tal como suena: cada parte con su color. */}
        <div
          aria-hidden
          className="flex h-28 gap-1 rounded-[1.125rem] bg-deep px-4 py-5 inset-ring inset-ring-line sm:h-[clamp(6rem,17dvh,10rem)] sm:px-6 flat:h-18 flat:px-4 flat:py-3"
        >
          {sections.map(({ start, kind, bars, wave }) => (
            <span
              key={start}
              data-tone={kind}
              className="flex min-w-0 basis-0 text-bright"
              style={{ flexGrow: bars }}
            >
              <Wave values={wave} className="flex-1" />
            </span>
          ))}
        </div>
      </div>

      <nav className="grid gap-2.5 sm:grid-cols-3 sm:gap-4 flat:grid-cols-1 flat:gap-2">
        {ENTRIES.map(({ href, tone, icon: Icon, title, detail }) => (
          <a
            key={href}
            href={href}
            data-tone={tone}
            className="key grid grid-cols-[auto_1fr_auto] items-center gap-4 rounded-2xl p-4 transition-[filter,scale] hover:brightness-115 active:scale-[0.98] sm:grid-cols-[1fr_auto] sm:content-start sm:gap-y-7 sm:p-6 flat:grid-cols-[auto_1fr_auto] flat:gap-4 flat:p-3.5"
          >
            <Icon aria-hidden className="size-7 text-bright sm:size-8 flat:size-7" />
            <span className="sm:order-last sm:col-span-2 flat:order-none flat:col-span-1">
              <span className="block text-xl leading-tight font-semibold tracking-tight">
                {title}
              </span>
              <span className="mt-1 block text-[0.9375rem] leading-snug text-soft">{detail}</span>
            </span>
            <ArrowRight aria-hidden className="size-5 text-soft" />
          </a>
        ))}
      </nav>
    </main>
  );
}
