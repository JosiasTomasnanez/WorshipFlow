import { FolderPlus, Gauge, Info, Play, Users } from "lucide-react";
import { useMemo } from "react";
import { leader } from "../band/leader";
import { demoSong } from "../song/demo";
import { toneOf } from "../song/tone";
import { Brand } from "./brand";
import { Disc } from "./disc";
import { useFresh } from "./fresh";
import type { Played } from "./glance";
import { Install } from "./status";
import { Tile } from "./tile";

const OTHERS = [
  ...(leader ? [{ href: "#banda", icon: Users, tone: "interlude", title: "Banda conectada" }] : []),
  { href: "#prueba", icon: Gauge, tone: "prechorus", title: "Probar este equipo" },
  { href: "#acerca", icon: Info, tone: "base", title: "Acerca de" },
];

const hymn: readonly Played[] = demoSong("full").sections.map((section) => ({
  ...{ tone: toneOf(section), bars: section.bars, wave: section.wave },
}));

/** El inicio mientras no hay canciones propias: qué es la app y por dónde se empieza. */
export function Welcome() {
  const fresh = useFresh();
  const songs = useMemo(() => [hymn], []);
  return (
    <main data-fresh={fresh || undefined} className="glow relative grid min-h-dvh overflow-clip">
      <div className="welcome screen-pad relative mx-auto grid w-full max-w-7xl">
        <header className="z-1 flex items-start justify-between gap-4 [grid-area:brand]">
          <Brand />
          <Install />
        </header>

        {/* El himno de ejemplo, tal como suena: cada parte con su color. */}
        <div className="stage">
          <a
            href="#pianista"
            aria-label="Modo pianista, con un himno de ejemplo"
            className="group rounded-full transition-[scale] duration-300 active:scale-[0.98]"
          >
            <Disc
              songs={songs}
              record="pianista"
              {...{ lines: 176, inner: 54, thick: 1.6 }}
              turning
              className="arrive"
            >
              <span className="arrive-late relative grid justify-items-center">
                <span className="grid aspect-square w-[28cqw] place-items-center rounded-full key-lit shadow-[0_0_3.5rem_-0.375rem_rgb(220_230_245/0.55)] transition-[scale] duration-300 group-hover:scale-105">
                  <Play
                    aria-hidden
                    className="size-[42%] translate-x-[6%] fill-current stroke-none"
                  />
                </span>
                <span className="tiny:hidden absolute top-full mt-[2.5cqw] text-[max(0.75rem,3.2cqw)] whitespace-nowrap text-soft">
                  Probá con un himno
                </span>
              </span>
            </Disc>
          </a>
        </div>

        <div className="words relative z-1 grid gap-5 self-end [grid-area:words] low:gap-3.5 flat:gap-2.5">
          <div className="rise">
            <p className="text-[clamp(2.375rem,13vw,3.25rem)] leading-[0.98] font-bold tracking-[-0.055em] max-w-[6.8em] text-balance sm:text-6xl flat:text-[2.25rem] tall:text-7xl desk:text-7xl">
              Toquen con toda la banda.
            </p>
            <p className="mt-3 max-w-md text-[1.0625rem] leading-snug text-soft text-pretty sm:text-xl flat:mt-2 flat:text-base">
              Pistas, click y letra para tocar en vivo, en cualquier equipo y sin internet.
            </p>
          </div>
          <nav className="grid max-w-xl gap-2.5">
            <a
              href="#cargar"
              className="rise key-lit flex min-h-16 items-center gap-4 rounded-2xl px-5 py-3 transition duration-200 active:scale-[0.98] low:min-h-13 low:py-2"
              style={{ animationDelay: "120ms" }}
            >
              <FolderPlus aria-hidden className="size-7 shrink-0" />
              <span>
                <span className="block text-xl leading-tight font-semibold tracking-tight">
                  Cargar una canción
                </span>
                <span className="mt-0.5 block text-sm leading-snug opacity-75 low:hidden">
                  Con sus pistas, desde Drive o con los acordes
                </span>
              </span>
            </a>
            <div
              className="rise grid auto-cols-fr grid-flow-col gap-2.5"
              style={{ animationDelay: "190ms" }}
            >
              {OTHERS.map((other) => (
                <Tile key={other.href} {...other} />
              ))}
            </div>
          </nav>
        </div>
      </div>
    </main>
  );
}
