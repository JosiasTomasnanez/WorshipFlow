import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCheck,
  CopyCheck,
  ListOrdered,
  Megaphone,
  Merge,
  PencilLine,
  Play,
  Repeat1,
  RotateCcw,
  Scissors,
  SlidersVertical,
  Square,
  StepBack,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import {
  type Arrangement,
  arrange,
  LONGEST,
  lengthOf,
  measures,
  type Part,
  recorded,
  recut,
  sameArrangement,
} from "../song/arrangement";
import { keepUnfinished, reorders, USUAL, unfinished } from "../song/arrangements";
import type { Notation } from "../song/chords";
import { lasting, type Section, type SectionKind, type Song } from "../song/demo";
import {
  add,
  again,
  alike,
  cut,
  type Draft,
  drop,
  earlier,
  hinted,
  join,
  move,
  partAt,
  rename,
  shorten,
  stageAlike,
  stage as staged,
} from "../song/draft";
import { passing } from "../song/endless";
import { hintOf, lessOf, partOf, sceneOf } from "../song/scene";
import { colorsIn, toneOf } from "../song/tone";
import { Name } from "../ui/name";
import { Tabs } from "../ui/tabs";
import { barsAndBeats, beats, minutes } from "../ui/time";
import { TouchButton } from "../ui/touch-button";
import { EndlessTiles } from "./endless-tiles";
import { HintSheet } from "./hint";
import { LiveButton } from "./live-button";
import type { View } from "./look";
import { Nudge } from "./nudge";
import type { Loading } from "./opened";
import { PartName } from "./part-name";
import { Recording } from "./recording";
import { ScenePanel, sceneWords } from "./scene-panel";
import { SongMap } from "./song-map";
import type { Stage } from "./stage";

export type Tab = "order" | "parts" | "sound";

const TABS = [
  { id: "order", name: "Orden", icon: ListOrdered },
  { id: "parts", name: "Partes", icon: Scissors },
  { id: "sound", name: "Sonido", icon: SlidersVertical },
] as const;

/** Compases que se escuchan antes de una parte, para oír cómo se llega. */
const LEAD_IN = 2;
/** Milisegundos que tarda en apagarse lo que se estaba escuchando. */
const HUSH = 150;

interface ArrangerProps {
  /** La canción como se grabó. */
  song: Song;
  /** El orden que se arma, como está guardado. */
  saved: Arrangement;
  /** Cuál es. Sin esto, el de siempre. */
  which?: string | undefined;
  /** Cómo se llama. El de siempre no hace falta decirlo. */
  name?: string | undefined;
  /** Si cambiarlo cambia lo que se toca en otros lados, cuál es: se pregunta si va a ser solo por esta vez. */
  shared?: string | undefined;
  save: (arrangement: Arrangement, once: boolean) => boolean | Promise<boolean>;
  /** Por dónde se empieza. */
  first?: Tab;
  notation: Notation;
  /** Lo que está sonando para probar, o listo para sonar. */
  stage: Stage | null;
  view: View;
  loading: Loading | null;
  problem: string | null;
  /** Abre esta versión de la canción, para escucharla. */
  onTry: (song: Song) => void;
  onCancel: () => void;
  /** Quedó así. Ya está guardado, salvo que el equipo no haya podido. */
  onDone: (arrangement: Arrangement, once: boolean) => void;
}

/** A cuáles les toca lo mismo, si la app sabe qué parte es. */
const ALIKE: Partial<Record<SectionKind, string>> = {
  intro: "las intros",
  verse: "los versos",
  prechorus: "los precoros",
  chorus: "los coros",
  bridge: "los puentes",
  ending: "los finales",
};

/** Lo que hay que contestar antes de salir. */
type Question = "leave" | "once" | "unsaved";

/**
 * Antes de empezar: en qué partes se corta la canción, cuáles van, en qué orden y cuántas veces. Usa
 * el mismo mapa con el que después se toca, así se ve como va a ir.
 */
export function Arranger(props: ArrangerProps) {
  const { song, saved, which, shared, save, notation, stage, view, loading, problem } = props;
  const { first = "order", onTry, onCancel, onDone } = props;
  const [tab, setTab] = useState<Tab>(first);
  const [left] = useState(() => {
    const before = unfinished(song, which);
    return before && !sameArrangement(before, saved) ? before : null;
  });
  const [steps, setSteps] = useState<readonly Draft[]>(() =>
    // Deshacer vuelve a lo guardado.
    [saved, ...(left ? [left] : [])].map((one) => ({ ...one, chosen: 0, bar: 0 })),
  );
  const [naming, setNaming] = useState(false);
  const [hinting, setHinting] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);
  /** En el sonido, si se ve cada pista por separado. */
  const [each, setEach] = useState(false);
  /** Lo que sonaba cambió: hay que seguir escuchando, con lo nuevo. */
  const [redo, setRedo] = useState(false);
  /** Lo que contestaron: si es solo por esta vez. */
  const [once, setOnce] = useState(false);
  /** Lo que se pidió escuchar y todavía no empezó. */
  const [cue, setCue] = useState<{ song: Song; from: number } | null>(null);

  const draft = steps.at(-1) as Draft;
  const { parts, order, chosen } = draft;
  const empty = order.length === 0;
  const original = useMemo(() => recorded(song), [song]);
  const bars = useMemo(() => measures(song), [song]);
  const source = useMemo(() => recut(song, parts), [song, parts]);
  const built = useMemo(
    () => (order.length > 0 ? arrange(song, { parts, order }) : { ...song, sections: [] }),
    [song, parts, order],
  );

  // Al escuchar, de las partes sin final se sigue solo: es para oír cómo se llega y cómo se sale.
  const through = useMemo(() => passing(built), [built]);
  // Para buscar los cortes se escucha la grabación entera, que no cambia al cortar.
  const heard = tab === "parts" ? song : through;
  const sounding = stage?.song === heard && view.mode === "playing" ? stage : null;
  const bar =
    sounding && tab === "parts" ? (original.parts[view.section]?.bar ?? 0) + view.bar : draft.bar;
  const part = partAt(parts, bar);
  const here = parts[part] as Part;
  const { name, early } = here;
  const item = order[chosen];
  const scene = sceneOf(item) ?? {};
  const hint = hintOf(item);
  /** La elegida, con todo lo que tiene grabado. */
  const whole = source.sections[partOf(item) ?? -1];

  useEffect(() => {
    if (cue && stage?.song === cue.song) stage.listen(cue.from);
  }, [cue, stage]);
  useEffect(() => {
    if (sounding || problem) setCue(null);
  }, [sounding, problem]);

  const listenFrom = (from: number) => {
    if (sounding) return sounding.listen(from);
    onTry(heard);
    setCue({ song: heard, from });
  };
  /** Con lo que se acaba de cambiar, desde un poco antes de la parte: así se oye el cambio. */
  useEffect(() => {
    if (!redo) return;
    setRedo(false);
    onTry(through);
    setCue({ song: through, from: leadIn(chosen) });
  });

  const leadIn = (index: number) => {
    const start = built.sections[index]?.start ?? 0;
    const bar = bars[0] as { start: number; end: number };
    return Math.max(0, start - LEAD_IN * (bar.end - bar.start));
  };
  const stop = () => {
    setCue(null);
    sounding?.stopNow();
  };
  /** Al salir la canción se cierra: si algo sonaba, primero se apaga. */
  const goodbye = (then: () => void) => {
    keepUnfinished(song, null);
    stop();
    if (sounding) setTimeout(then, HUSH);
    else then();
  };
  const toggle = () => {
    if (empty && tab !== "parts") return;
    if (!sounding) return listenFrom(tab === "parts" ? (bars[bar]?.start ?? 0) : leadIn(chosen));
    pick({ bar });
    stop();
  };

  /** Elegir no cuenta como un cambio: no se deshace. */
  const pick = (news: Partial<Draft>) => setSteps([...steps.slice(0, -1), { ...draft, ...news }]);
  const edit = (next: Draft) => {
    if (sameArrangement(next, draft)) return pick(next);
    setSteps([...steps, next]);
    changed();
  };
  /** Lo que sonaba ya no es lo que se ve. La grabación, en cambio, sigue igual. */
  const changed = () => {
    if (tab === "order") stop();
    else if (tab === "sound" && (sounding || cue)) setRedo(true);
  };
  const undo = () => {
    if (steps.length === 1) return;
    setSteps(steps.slice(0, -1));
    changed();
  };
  const leave = () => {
    if (sameArrangement(draft, saved)) return goodbye(onCancel);
    stop();
    setQuestion("leave");
  };
  const finish = async (once: boolean) => {
    const done = { parts, order };
    setOnce(once);
    if (!(await save(done, once)) && question !== "unsaved") {
      stop();
      return setQuestion("unsaved");
    }
    goodbye(() => onDone(done, once));
  };
  const ready = () => {
    if (!shared || !reorders(saved, { parts, order }, bars.length)) return finish(false);
    stop();
    setQuestion("once");
  };
  /** Quien marca mientras escucha toca un poco antes o después del golpe: vale el más cercano. */
  const cutNow = () => {
    if (!sounding) return edit(cut(draft));
    const at = bars.findIndex(({ start, end }) => sounding.position() < (start + end) / 2);
    if (at > 0) edit(cut({ ...draft, bar: at }));
  };

  useEffect(() => {
    const same = sameArrangement({ parts, order }, saved);
    keepUnfinished(song, same ? null : { parts, order }, which);
  }, [song, saved, which, parts, order]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const onButton = event.target instanceof Element && event.target.closest("button");
      if (event.key === "Escape") leave();
      else if (event.key === "z" && (event.ctrlKey || event.metaKey)) undo();
      else if (event.key === " " && !onButton && !event.repeat && !question) toggle();
      else return;
      event.preventDefault();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  const starts = parts[part]?.bar === bar;
  const count = tab === "parts" ? parts.length : order.length;
  const size = count === 1 ? "1 parte" : `${count} partes`;
  const facts = [props.name, size, ...(tab === "parts" ? [] : [minutes(lasting(built))])];
  const shown = tab === "parts" ? here : built.sections[chosen];
  const tone = shown && toneOf(shown);
  const onReset = sameArrangement(draft, original)
    ? undefined
    : () => edit({ ...original, chosen: 0, bar: 0 });
  // Lo más urgente primero.
  const news =
    problem ??
    (cue && loading?.text) ??
    (left && draft === steps[1] ? "Seguís con lo que había quedado sin guardar." : null);

  return (
    <div data-tone={tone} className="contents">
      <header className="flex min-w-0 items-center gap-2 [grid-area:top] flat:flex-wrap flat:gap-y-1.5 desk:gap-4">
        <TouchButton
          means="salir"
          aria-label="Salir"
          onTap={leave}
          className="-mr-1.5 -ml-3 grid size-11 shrink-0 place-items-center rounded-xl flat:h-9"
        >
          <X aria-hidden className="size-6" />
        </TouchButton>
        <div className="min-w-0 flex-1 desk:flex desk:items-baseline desk:gap-4">
          <h1 className="truncate text-xl leading-tight font-semibold tracking-tight flat:text-base desk:text-2xl">
            {song.title}
          </h1>
          <p className="mt-1 truncate font-mono text-[0.8125rem] leading-none whitespace-nowrap text-soft flat:mt-0.5 desk:mt-0 desk:text-base">
            {facts.filter(Boolean).join(" · ")}
          </p>
        </div>
        <Tabs
          label="Qué se arma"
          tabs={TABS}
          value={tab}
          onChange={(next) => {
            pick({ bar });
            stop();
            setTab(next);
          }}
        />
      </header>

      {tab !== "parts" && !empty && (
        <SongMap
          label="Así va a ir"
          song={built}
          chosen={chosen}
          slides
          {...(sounding && { view, position: () => sounding.position() })}
          onPick={(index) => {
            pick({ chosen: index });
            if (sounding) listenFrom(leadIn(index));
          }}
        />
      )}
      {tab !== "parts" && empty && (
        <p className="grid h-(--row-most) place-items-center rounded-[0.6875rem] border-2 border-dashed border-line px-4 text-center text-soft [grid-area:map]">
          {tab === "order"
            ? "Tocá las partes de abajo en el orden en que van."
            : "Primero armá el orden."}
        </p>
      )}
      {tab === "parts" && (
        <SongMap
          label="Partes grabadas"
          song={source}
          chosen={part}
          slides
          onPick={(index) => {
            const first = parts[index]?.bar ?? 0;
            pick({ bar: first });
            if (sounding) listenFrom(bars[first]?.start ?? 0);
          }}
        />
      )}

      {tab === "sound" && (
        <Panel
          key="sound"
          title={built.sections[chosen]?.name ?? "Sonido"}
          tinted
          steady={!problem}
          hint={
            news ??
            (partOf(item) === null
              ? "Elegí arriba una parte de la canción."
              : sceneWords(song, scene) || "Cambia solo al llegar a esta parte.")
          }
          onReset={onReset}
        >
          {partOf(item) !== null && (
            <ScenePanel
              song={song}
              scene={scene}
              bars={built.sections[chosen]?.bars ?? 1}
              each={each}
              onEach={setEach}
              onChange={(next) => edit(staged(draft, next))}
            />
          )}
        </Panel>
      )}
      {tab === "order" && (
        <Panel
          key="order"
          title="Agregar una parte"
          hint={
            news ??
            (order.length < LONGEST
              ? "Se suma después de la que está elegida arriba."
              : "No entran más partes.")
          }
          onReset={onReset}
        >
          <div className="palette">
            <SongMap
              label="Partes grabadas"
              song={source}
              slides
              onPick={order.length < LONGEST ? (index) => edit(add(draft, index)) : undefined}
            />
          </div>
          <EndlessTiles
            song={song}
            onPick={order.length < LONGEST ? (what) => edit(add(draft, what)) : undefined}
          />
          {whole && (
            <div
              data-tone={toneOf(whole)}
              className="mt-4 flex flex-col gap-2.5 border-t border-line pt-3.5"
            >
              <Length
                song={source}
                section={whole}
                less={lessOf(item)}
                onChange={(less) => edit(shorten(draft, less))}
              />
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="min-w-0 flex-1 text-sm leading-tight font-semibold desk:text-base">
                  Indicación
                  <p className="font-normal text-soft">para la banda</p>
                </div>
                <TouchButton
                  means="indicación"
                  onTap={() => {
                    stop();
                    setHinting(true);
                  }}
                  className={`key flex min-h-11 w-60 shrink-0 items-center justify-center gap-2 rounded-xl px-3 text-sm leading-tight font-semibold min-[400px]:w-64 desk:w-96 desk:text-base ${hint ? "text-bright" : ""}`}
                >
                  <Megaphone aria-hidden className="size-4.5 shrink-0" />
                  <Name>{hint ?? "Agregar"}</Name>
                </TouchButton>
              </div>
            </div>
          )}
        </Panel>
      )}
      {tab === "parts" && (
        <Panel
          key="parts"
          title={name}
          tinted
          hint={
            news ??
            (early > 0
              ? `Entra ${beats(early)} antes: no se pierde el comienzo.`
              : "Tocá dónde empieza otra parte y cortá ahí.")
          }
          onReset={onReset}
        >
          <Recording
            measures={bars}
            parts={parts}
            notation={notation}
            bar={bar}
            position={sounding && (() => sounding.position())}
            onPick={(index) => {
              pick({ bar: index });
              if (sounding) listenFrom(bars[index]?.start ?? 0);
            }}
          />
        </Panel>
      )}

      {question === "leave" && (
        <Ask text="¿Salir sin guardar los cambios?">
          <LiveButton icon={Trash2} name="Salir sin guardar" onTap={() => goodbye(onCancel)} />
          <LiveButton lit icon={PencilLine} name="Seguir armando" onTap={() => setQuestion(null)} />
        </Ask>
      )}
      {question === "once" && (
        <Ask
          text={shared === USUAL ? "¿Va a ir así siempre?" : `¿Cambia «${shared}» en todos lados?`}
        >
          <LiveButton icon={PencilLine} name="Seguir armando" onTap={() => setQuestion(null)} />
          <LiveButton
            icon={CheckCheck}
            name={shared === USUAL ? "Sí, siempre" : "Sí, en todos"}
            onTap={() => finish(false)}
          />
          <LiveButton lit icon={Check} name="Solo esta vez" onTap={() => finish(true)} />
        </Ask>
      )}
      {question === "unsaved" && (
        <Ask text="Este equipo no pudo guardarlo: al cerrar la app se pierde.">
          <LiveButton icon={Check} name="Usarlo igual" onTap={() => finish(once)} />
          <LiveButton lit icon={PencilLine} name="Seguir armando" onTap={() => setQuestion(null)} />
        </Ask>
      )}
      {!question && (
        <div className="grid min-h-0 auto-rows-fr grid-cols-4 gap-2 [grid-area:controls] flat:grid-cols-2 tight:gap-1.5 desk:grid-cols-8 desk:gap-3">
          {tab === "sound" && (
            <>
              <LiveButton
                wide
                icon={CopyCheck}
                name="Copiar a"
                detail={ALIKE[built.sections[chosen]?.kind ?? "endless"] ?? "las del mismo nombre"}
                disabled={alike(draft).length === 0 || sameArrangement(stageAlike(draft), draft)}
                className="col-span-2"
                onPress={() => edit(stageAlike(draft))}
              />
              <LiveButton
                wide
                icon={RotateCcw}
                name="Sin cambios"
                detail="en esta parte"
                disabled={sceneOf(item) === undefined}
                className="col-span-2"
                onPress={() => edit(staged(draft, {}))}
              />
            </>
          )}
          {tab === "order" && (
            <>
              <Tool icon={ArrowLeft} name="Antes" from={draft} to={move(draft, -1)} edit={edit} />
              <Tool icon={ArrowRight} name="Después" from={draft} to={move(draft, 1)} edit={edit} />
              <Tool icon={Repeat1} name="Una vez más" from={draft} to={again(draft)} edit={edit} />
              <Tool icon={Trash2} name="Quitar" from={draft} to={drop(draft)} edit={edit} />
            </>
          )}
          {tab === "parts" && (
            <>
              {starts && !sounding && part > 0 ? (
                <LiveButton
                  wide
                  icon={Merge}
                  name="Unir"
                  detail={`con ${parts[part - 1]?.name}`}
                  className="col-span-2"
                  onPress={() => edit(join(draft))}
                />
              ) : (
                <LiveButton
                  wide
                  icon={Scissors}
                  name="Cortar acá"
                  detail={sounding ? "cuando cambie" : `compás ${bar + 1}`}
                  disabled={!sounding && cut(draft) === draft}
                  className="col-span-2"
                  onPress={cutNow}
                />
              )}
              <LiveButton
                icon={PencilLine}
                name="Nombre"
                onTap={() => {
                  // Si siguiera sonando, al elegir el nombre ya sería otra parte.
                  pick({ bar });
                  stop();
                  setNaming(true);
                }}
              />
              <LiveButton
                icon={StepBack}
                name="Entra antes"
                detail={early > 0 ? beats(early) : undefined}
                lit={early > 0}
                disabled={part === 0}
                // Con tres renglones, en una pantalla baja el dibujo no entra.
                className={early > 0 ? "low:[&>svg]:hidden" : ""}
                onPress={() => edit(earlier({ ...draft, bar }, song.beatsPerBar))}
              />
            </>
          )}
          <LiveButton
            icon={sounding ? Square : Play}
            name={cue ? "Cargando" : sounding ? "Parar" : "Escuchar"}
            disabled={cue !== null || (empty && tab !== "parts")}
            // Espera al clic: es lo que el navegador acepta para empezar a sonar.
            onTap={toggle}
          />
          <LiveButton icon={Undo2} name="Deshacer" disabled={steps.length === 1} onPress={undo} />
          <LiveButton
            wide
            lit
            icon={Check}
            name="Listo"
            disabled={empty}
            className="col-span-2"
            onTap={ready}
          />
        </div>
      )}
      {hinting && whole && (
        <HintSheet
          name={whole.name}
          hint={hint ?? ""}
          onHint={(next) => edit(hinted(draft, next))}
          onClose={() => setHinting(false)}
        />
      )}
      {naming && (
        <PartName
          name={name}
          colors={colorsIn(parts)}
          onName={(next, color) => edit(rename({ ...draft, bar }, next, color))}
          onClose={() => setNaming(false)}
        />
      )}
    </div>
  );
}

interface LengthProps {
  song: Song;
  section: Section;
  less: number;
  onChange: (less: number) => void;
}

/** Hasta dónde se la toca: puede terminar antes, golpe por golpe. */
function Length({ song, section, less, onChange }: LengthProps) {
  const { bars, beats, most } = lengthOf(song, section, less);
  const now = Math.min(less, most);
  return (
    <Nudge
      value={barsAndBeats(bars, beats)}
      less={{ name: "Un golpe menos", onClick: now < most ? () => onChange(now + 1) : undefined }}
      more={{ name: "Un golpe más", onClick: now > 0 ? () => onChange(now - 1) : undefined }}
    >
      <Name className="text-bright">{section.name}</Name>
      <p className="font-normal text-soft">dura</p>
    </Nudge>
  );
}

/** Una pregunta en el lugar de los botones. */
const Ask = ({ text, children }: { text: string; children: ReactNode }) => (
  <div
    role="alert"
    className="flex min-h-0 flex-col justify-center gap-2 [grid-area:controls] desk:flex-row desk:items-center desk:gap-3"
  >
    <p className="text-center leading-tight font-medium text-balance desk:flex-1 desk:text-left desk:text-xl">
      {text}
    </p>
    <div className="grid flex-1 auto-cols-fr grid-flow-col gap-2 flat:grid-flow-row desk:h-full desk:flex-2 desk:gap-3">
      {children}
    </div>
  </div>
);

interface PanelProps {
  title: string;
  /** Con el color de la parte elegida. */
  tinted?: boolean;
  hint: string;
  /** El texto cambia con cada toque: va siempre en un renglón, así lo de abajo no se corre. */
  steady?: boolean;
  /** Vuelve a como se grabó, si se cambió algo. */
  onReset?: (() => void) | undefined;
  children: ReactNode;
}

const Panel = ({ title, tinted, hint, steady, onReset, children }: PanelProps) => (
  <section
    aria-label={title}
    className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[1.125rem] bg-deep inset-ring inset-ring-line [grid-area:panel]"
  >
    <header className="flex min-h-(--head) shrink-0 items-center gap-3 border-b border-line px-4 py-2 desk:px-6.5">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2
          className={`truncate text-lg leading-tight font-semibold flat:text-base desk:text-2xl ${tinted ? "text-bright" : ""}`}
        >
          {title}
        </h2>
        <p
          role="status"
          className={`text-sm leading-tight text-soft desk:text-base ${steady ? "truncate" : "text-pretty"}`}
        >
          {hint}
        </p>
      </div>
      {/* Está siempre, así el texto de al lado no se acomoda de nuevo con el primer cambio. */}
      <TouchButton
        means="original"
        aria-label="Volver a como se grabó"
        disabled={!onReset}
        onTap={onReset}
        className="key relative flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs leading-tight font-semibold transition-opacity before:absolute before:-inset-2 disabled:opacity-40 desk:px-4 desk:text-base"
      >
        <RotateCcw aria-hidden className="size-3.5 desk:size-4.5" />
        <span aria-hidden className="max-w-min desk:max-w-none">
          {"Como\u00a0se grabó"}
        </span>
      </TouchButton>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 scrollbar-none desk:p-5">
      {children}
    </div>
  </section>
);

interface ToolProps {
  icon: typeof ArrowLeft;
  name: string;
  from: Draft;
  /** Cómo quedaría. Si es lo mismo, no se puede y el botón está apagado. */
  to: Draft;
  edit: (draft: Draft) => void;
}

const Tool = ({ icon, name, from, to, edit }: ToolProps) => (
  <LiveButton icon={icon} name={name} disabled={from === to} onPress={() => edit(to)} />
);
