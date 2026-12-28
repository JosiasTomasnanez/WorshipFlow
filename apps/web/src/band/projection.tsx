import { Maximize, Minimize, Moon, SlidersHorizontal, Sun } from "lucide-react";
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { Song } from "../song/demo";
import { toneOf } from "../song/tone";
import { onLateFonts } from "../ui/fonts";
import { recall, remember } from "../ui/memory";
import { useFrame } from "../ui/use-frame";
import type { Follower } from "./follower";
import { type Ahead, ahead, type Slide, slideNow, slidesOf } from "./slides";

/** Lo que muestra este equipo: lo de un músico, o la letra en grande, para la gente o para los coristas. */
export type Screen = "band" | "lyrics" | "choir";
const SCREEN = "banda: qué veo";
export function savedScreen(): Screen {
  const saved = recall(SCREEN);
  return saved === "lyrics" || saved === "choir" ? saved : "band";
}
export const keepScreen = (screen: Screen) => remember(SCREEN, screen);

/** Cuánto quedan a la vista los botones después de mover el mouse, en milisegundos. */
const LINGER = 3000;
const BLANK = "negro";

interface ProjectionProps {
  follower: Follower;
  /** Además dice en qué parte van, y cómo empieza lo que sigue. */
  choir: boolean;
  onOptions: () => void;
}

/**
 * La letra sola, para un proyector o una tele. No usa los colores de la app: en una pared, todo lo que no es
 * negro se ve como un rectángulo de luz.
 */
export function Projection({ follower, choir, onOptions }: ProjectionProps) {
  const { song, turn } = follower;
  const [dark, setDark] = useState(false);
  const [stirred, stir] = useStirred();
  /** La gente no tiene por qué ver las instrucciones entre una canción y otra. */
  const [begun, begin] = useState(false);
  useEffect(() => {
    if (song) begin(true);
  }, [song]);
  useEffect(() => {
    const onKey = ({ key, repeat }: KeyboardEvent) => {
      // La `b` y el punto son las de apagar la pantalla en cualquier programa de presentaciones.
      if (!repeat && (key === "b" || key === "B" || key === ".")) setDark((now) => !now);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  const shown = stirred || !begun;
  /** El toque que hace aparecer los botones no es para ninguno: al apoyar el dedo todavía no se veían. */
  const waking = useRef(false);
  return (
    <main
      onPointerDownCapture={() => {
        waking.current = !shown;
      }}
      // Con el teclado o el control de una tele no hay dedo.
      onClickCapture={(event) => waking.current && event.detail > 0 && event.stopPropagation()}
      onPointerMove={stir}
      onPointerDown={stir}
      onFocus={stir}
      className={`relative h-full overflow-hidden bg-black text-white select-none ${shown ? "" : "cursor-none"}`}
    >
      {song && turn ? (
        <Slides key={turn.song} follower={follower} song={song} choir={choir} dark={dark} />
      ) : (
        !begun && (
          <p
            role="status"
            className="grid h-full place-content-center px-8 text-center text-2xl text-balance"
          >
            {follower.link === "in"
              ? "Lista. Cuando abran una canción, la letra aparece acá sola."
              : "Buscando al equipo que dirige. Fijate que estén en el mismo wifi."}
          </p>
        )
      )}
      <div
        className={`absolute inset-x-0 bottom-0 flex flex-wrap justify-center gap-3 p-5 transition-opacity duration-300 focus-within:opacity-100 ${shown ? "opacity-100" : "pointer-events-none opacity-0"}`}
      >
        <Control icon={dark ? <Sun /> : <Moon />} pressed={dark} onTap={() => setDark(!dark)}>
          {dark ? "Mostrar la letra" : "Apagar la letra"}
        </Control>
        <WholeScreen />
        <Control icon={<SlidersHorizontal />} onTap={onOptions}>
          Mi pantalla
        </Control>
      </div>
    </main>
  );
}

interface SlidesProps {
  follower: Follower;
  song: Song;
  choir: boolean;
  dark: boolean;
}

/** Lo que se ve, y para los coristas lo que hay alrededor. */
interface Scene {
  at: ReturnType<typeof slideNow>;
  /** La parte de la que es la letra. */
  part: number;
  next: Ahead | null;
}
const alike = (one: Scene, other: Scene) => JSON.stringify(one) === JSON.stringify(other);

/**
 * Están todas dibujadas y se ve una sola. Así el tamaño es el mismo en toda la canción, el que hace entrar a la
 * más larga, y pasar a otra no tiene nada que medir.
 */
function Slides({ follower, song, choir, dark }: SlidesProps) {
  const slides = useMemo(() => slidesOf(song), [song]);
  const now = (): Scene => {
    const view = follower.view();
    const at = slideNow(song, slides, view, follower.position());
    const part = typeof at === "number" ? (slides[at] as Slide).section : view.section;
    return { at, part, next: ahead(song, slides, view, at) };
  };
  const [scene, setScene] = useState(now);
  useFrame(() => {
    // Entre que llega otra canción y se la dibuja, lo que se sabe ya es de la otra.
    if (follower.song !== song) return;
    const next = now();
    if (!alike(next, scene)) setScene(next);
  });
  const box = useWallFit();
  const face = (on: boolean) =>
    `grid content-center justify-items-center [grid-area:1/1] transition-opacity duration-200 ${on ? "" : "opacity-0"}`;
  const { at, part, next } = scene;
  const visible = dark ? BLANK : at;
  const here = song.sections[part];
  const after = next ? song.sections[next.section] : undefined;
  return (
    <div className={`flex h-full flex-col ${choir ? "gap-[2vh] px-[4%] py-[3vh]" : "p-[6%]"}`}>
      {choir && (
        <p
          data-tone={here && toneOf(here)}
          className={`shrink-0 text-center text-[max(1.375rem,5vh)] leading-tight font-bold tracking-tight text-bright ${dark || at === "title" ? "invisible" : ""}`}
        >
          {here?.name}
          {here?.hint && <span className="font-medium text-white/85">{` · ${here.hint}`}</span>}
        </p>
      )}
      <div
        ref={box}
        className="grid min-h-0 flex-1 overflow-hidden text-center leading-[1.22] font-semibold tracking-tight data-whole:[&_[data-line]]:whitespace-nowrap"
      >
        <div aria-hidden={visible !== "title"} className={face(visible === "title")}>
          <h1 className="text-balance wrap-anywhere">{song.title}</h1>
          <p className="mt-[0.6em] text-[0.45em] font-medium text-balance text-white/70 wrap-anywhere">
            {song.credits}
          </p>
        </div>
        {slides.map(({ section, bar, lines }, index) => (
          <div
            key={`${section} ${bar}`}
            aria-hidden={visible !== index}
            className={face(visible === index)}
          >
            {lines.map((line, place) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: no cambian de lugar, y puede haber dos iguales.
              <p key={place} data-line className="text-balance wrap-anywhere">
                {line}
              </p>
            ))}
          </div>
        ))}
      </div>
      {choir && (
        <p
          data-tone={after && toneOf(after)}
          className={`h-[2.5em] shrink-0 content-center text-center text-[max(1.125rem,4vh)] leading-tight text-balance text-white/70 ${dark ? "invisible" : ""}`}
        >
          {next ? (
            <>
              {"Sigue "}
              {(next.section !== part || !next.line) && (
                <b className="font-bold text-bright">{`${after?.name} `}</b>
              )}
              {next.line}
            </>
          ) : (
            "Ahí termina"
          )}
        </p>
      )}
    </div>
  );
}

/** Cuánto más grande tiene que quedar la letra para que valga la pena partir los renglones. */
const WORTH_FOLDING = 1.5;
const LETTERS = [16, 240] as const;

/** La letra más grande con la que entra la que más ocupa. Cantando se lee mejor un renglón entero que uno partido. */
function useWallFit() {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    let gone = false;
    const biggest = (whole: boolean) => {
      element.toggleAttribute("data-whole", whole);
      let [low, high] = LETTERS as readonly [number, number];
      while (high - low > 1) {
        const size = (low + high) / 2;
        element.style.fontSize = `${size}px`;
        const fits =
          element.scrollHeight <= element.clientHeight &&
          element.scrollWidth <= element.clientWidth;
        if (fits) low = size;
        else high = size;
      }
      return low;
    };
    const fit = () => {
      if (gone) return;
      const folded = biggest(false);
      let size = biggest(true);
      if (folded > size * WORTH_FOLDING) {
        element.removeAttribute("data-whole");
        size = folded;
      }
      element.style.fontSize = `${size}px`;
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(element);
    onLateFonts(fit);
    return () => {
      gone = true;
      watch.disconnect();
    };
  }, []);
  return box;
}

function useStirred() {
  const [stirred, setStirred] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const stir = () => {
    setStirred(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setStirred(false), LINGER);
  };
  return [stirred, stir] as const;
}

const watchScreen = (listener: () => void) => {
  document.addEventListener("fullscreenchange", listener);
  return () => document.removeEventListener("fullscreenchange", listener);
};
export const useWhole = () =>
  useSyncExternalStore(watchScreen, () => document.fullscreenElement !== null);

/** Un iPhone no lo permite, y se puede mirar igual. */
export const fillScreen = (on: boolean) =>
  void (on ? document.documentElement.requestFullscreen?.() : document.exitFullscreen())?.catch(
    () => {},
  );

function WholeScreen() {
  const whole = useWhole();
  if (!document.fullscreenEnabled) return null;
  return (
    <Control icon={whole ? <Minimize /> : <Maximize />} onTap={() => fillScreen(!whole)}>
      {whole ? "Salir de pantalla completa" : "Pantalla completa"}
    </Control>
  );
}

interface ControlProps {
  icon: ReactNode;
  pressed?: boolean;
  onTap: () => void;
  children: string;
}

const Control = ({ icon, pressed, onTap, children }: ControlProps) => (
  <button
    type="button"
    aria-pressed={pressed}
    onClick={onTap}
    className="key inline-flex min-h-12 items-center gap-2.5 rounded-2xl px-5 font-semibold text-ink *:[svg]:size-5"
  >
    {icon}
    {children}
  </button>
);
