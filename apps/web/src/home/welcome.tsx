import { ArrowRight, FolderPlus, Gauge, Info, Piano, Users } from "lucide-react";
import { leader } from "../band/leader";
import { demoSong } from "../song/demo";
import { Wave } from "../ui/wave";
import { Install, SavedOffline } from "./status";

const ENTRIES = [
  {
    href: "#cargar",
    tone: "bridge",
    icon: FolderPlus,
    title: "Cargar una canción",
    detail: "Con sus pistas, desde Drive o con los acordes",
  },
  {
    href: "#pianista",
    tone: "chorus",
    icon: Piano,
    title: "Modo pianista",
    detail: "Probalo con un himno de ejemplo",
  },
  ...(leader
    ? [
        {
          href: "#banda",
          tone: "interlude",
          icon: Users,
          title: "Banda conectada",
          detail: "Los demás ven la misma pantalla en su celu",
        },
      ]
    : []),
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
];

const { sections } = demoSong("full");

/** El inicio mientras no hay canciones propias: qué es la app y por dónde se empieza. */
export const Welcome = () => (
  <main className="screen-pad mx-auto flex min-h-dvh max-w-6xl flex-col justify-center gap-6 sm:gap-[clamp(1.5rem,4.5dvh,2.5rem)] flat:grid flat:grid-cols-2 flat:content-center flat:items-center flat:gap-5">
    <div className="contents flat:grid flat:gap-4">
      <header>
        <h1 className="text-[2.75rem] leading-none font-bold tracking-[-0.045em] sm:text-7xl flat:text-[2.5rem]">
          WorshipFlow
        </h1>
        <p className="mt-3 max-w-md text-lg text-soft text-balance sm:text-xl flat:mt-2 flat:text-base flat:leading-snug">
          Pistas, click y letra para tocar en vivo. En cualquier equipo y sin internet.
        </p>
        <SavedOffline />
        <Install />
      </header>

      {/* El himno de ejemplo, tal como suena: cada parte con su color. */}
      <div
        aria-hidden
        className="flex h-24 gap-1 rounded-[1.125rem] bg-deep px-4 py-4 inset-ring inset-ring-line sm:h-[clamp(6rem,17dvh,10rem)] sm:px-6 sm:py-5 flat:h-18 flat:px-4 flat:py-3"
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

    <nav
      className={`grid gap-2.5 sm:grid-cols-2 sm:gap-4 flat:grid-cols-1 flat:gap-2 ${leader ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}
    >
      {ENTRIES.map(({ href, tone, icon: Icon, title, detail }) => (
        <a
          key={href}
          href={href}
          data-tone={tone}
          className="key grid grid-cols-[auto_1fr_auto] items-center gap-4 rounded-2xl p-4 transition-[filter,scale] hover:brightness-115 active:scale-[0.98] sm:grid-cols-[1fr_auto] sm:content-start sm:gap-y-7 sm:p-6 flat:grid-cols-[auto_1fr_auto] flat:gap-4 flat:p-3"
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
