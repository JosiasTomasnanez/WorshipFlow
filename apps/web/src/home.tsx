import { ArrowRight, Download, Gauge, Info, Piano } from "lucide-react";
import { Button } from "./ui/button";
import { useInstall } from "./ui/install";

const ENTRIES = [
  {
    href: "#prueba",
    tone: "chorus",
    icon: Gauge,
    title: "Probar este equipo",
    detail: "En un minuto te dice si sirve para tocar en vivo",
  },
  {
    href: "#pianista",
    tone: "verse",
    icon: Piano,
    title: "Modo pianista",
    detail: "Una muestra con un himno, para probarla y opinar",
  },
  {
    href: "#acerca",
    tone: "ending",
    icon: Info,
    title: "Acerca de",
    detail: "Qué es, licencia y agradecimientos",
  },
] as const;

export function Home() {
  const install = useInstall();
  return (
    <main className="grid min-h-dvh grid-rows-[1fr_auto] bg-ground">
      <header className="screen-pad mx-auto flex w-full max-w-5xl flex-col justify-end gap-3 pb-8">
        <h1 className="text-5xl font-bold tracking-tight sm:text-7xl">WorshipFlow</h1>
        <p className="max-w-md text-xl text-soft text-balance">
          Pistas, click y letra para tocar en vivo. En cualquier equipo y sin internet.
        </p>
        {install && (
          <Button icon={Download} onClick={install} className="mt-3 self-start">
            Instalar en este equipo
          </Button>
        )}
      </header>
      <nav>
        {ENTRIES.map(({ href, tone, icon: Icon, title, detail }) => (
          <a
            key={href}
            href={href}
            data-tone={tone}
            className="block bg-raised text-ink transition-[filter] hover:brightness-110"
          >
            <span className="mx-auto grid max-w-5xl grid-cols-[2rem_1fr_1.5rem] items-center gap-4 px-5 py-7">
              <Icon aria-hidden className="size-8 text-bright" />
              <span>
                <span className="block text-2xl font-bold">{title}</span>
                <span className="text-soft">{detail}</span>
              </span>
              <ArrowRight aria-hidden className="size-6 text-bright" />
            </span>
          </a>
        ))}
      </nav>
    </main>
  );
}
