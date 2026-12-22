import {
  ArrowLeft,
  ArrowRight,
  Check,
  ListOrdered,
  Merge,
  PencilLine,
  Play,
  Repeat1,
  RotateCcw,
  Scissors,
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
  measures,
  type Part,
  recorded,
  recut,
  sameArrangement,
} from "../song/arrangement";
import type { Notation } from "../song/chords";
import type { Song } from "../song/demo";
import {
  add,
  again,
  cut,
  type Draft,
  drop,
  earlier,
  join,
  move,
  partAt,
  rename,
} from "../song/draft";
import { Button } from "../ui/button";
import { press, tap } from "../ui/press";
import { Tabs } from "../ui/tabs";
import { minutes } from "../ui/time";
import { LiveButton } from "./live-button";
import type { View } from "./look";
import { PartName } from "./part-name";
import { Recording } from "./recording";
import { SongMap } from "./song-map";
import type { Stage } from "./stage";
import type { Loading } from "./use-stage";

type Tab = "order" | "parts";

const TABS = [
  { id: "order", name: "Orden", icon: ListOrdered },
  { id: "parts", name: "Partes", icon: Scissors },
] as const;

/** Compases que se escuchan antes de una parte, para oír cómo se llega. */
const LEAD_IN = 2;

interface ArrangerProps {
  /** La canción como se grabó. */
  song: Song;
  saved: Arrangement;
  notation: Notation;
  /** Lo que está sonando para probar, o listo para sonar. */
  stage: Stage | null;
  view: View;
  loading: Loading | null;
  problem: string | null;
  /** Abre esta versión de la canción, para escucharla. */
  onTry: (song: Song) => void;
  onCancel: () => void;
  onDone: (arrangement: Arrangement) => void;
}

/**
 * Antes de empezar: en qué partes se corta la canción, cuáles van, en qué orden y cuántas veces. Usa
 * el mismo mapa con el que después se toca, así se ve como va a ir.
 */
export function Arranger(props: ArrangerProps) {
  const { song, saved, notation, stage, view, loading, problem, onTry, onCancel, onDone } = props;
  const [tab, setTab] = useState<Tab>("order");
  const [steps, setSteps] = useState<readonly Draft[]>([{ ...saved, chosen: 0, bar: 0 }]);
  const [naming, setNaming] = useState(false);
  const [leaving, setLeaving] = useState(false);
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

  // Para buscar los cortes se escucha la grabación entera, que no cambia al cortar.
  const heard = tab === "order" ? built : song;
  const sounding = stage?.song === heard && view.mode === "playing" ? stage : null;
  const bar =
    sounding && tab === "parts" ? (original.parts[view.section]?.bar ?? 0) + view.bar : draft.bar;
  const part = partAt(parts, bar);
  const { name, kind, early } = parts[part] as Part;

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
  const leadIn = (index: number) => {
    const start = built.sections[index]?.start ?? 0;
    const bar = bars[0] as { start: number; end: number };
    return Math.max(0, start - LEAD_IN * (bar.end - bar.start));
  };
  const stop = () => {
    setCue(null);
    sounding?.stopNow();
  };
  const toggle = () => {
    if (!sounding) return listenFrom(tab === "order" ? leadIn(chosen) : (bars[bar]?.start ?? 0));
    pick({ bar });
    stop();
  };

  /** Elegir no cuenta como un cambio: no se deshace. */
  const pick = (news: Partial<Draft>) => setSteps([...steps.slice(0, -1), { ...draft, ...news }]);
  const edit = (next: Draft) => {
    if (sameArrangement(next, draft)) return pick(next);
    setSteps([...steps, next]);
    // Lo que sonaba ya no es lo que se ve. La grabación, en cambio, sigue igual.
    if (tab === "order") stop();
  };
  const undo = () => {
    if (steps.length === 1) return;
    setSteps(steps.slice(0, -1));
    if (tab === "order") stop();
  };
  const leave = () => {
    if (sameArrangement(draft, saved)) return onCancel();
    stop();
    setLeaving(true);
  };
  /** Quien marca mientras escucha toca un poco antes o después del golpe: vale el más cercano. */
  const cutNow = () => {
    if (!sounding) return edit(cut(draft));
    const at = bars.findIndex(({ start, end }) => sounding.position() < (start + end) / 2);
    if (at > 0) edit(cut({ ...draft, bar: at }));
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const onButton = event.target instanceof Element && event.target.closest("button");
      if (event.key === "Escape") leave();
      else if (event.key === "z" && (event.ctrlKey || event.metaKey)) undo();
      else if (event.key === " " && !onButton && !event.repeat && !leaving) toggle();
      else return;
      event.preventDefault();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  const starts = parts[part]?.bar === bar;
  const seconds = (built.sections.at(-1)?.end ?? 0) / song.timeline.sampleRate;
  const count = tab === "order" ? order.length : parts.length;
  const size = count === 1 ? "1 parte" : `${count} partes`;
  const tone = tab === "order" ? built.sections[chosen]?.kind : kind;
  const reset = !sameArrangement(draft, original) && (
    <Button
      icon={RotateCcw}
      onClick={() => edit({ ...original, chosen: 0, bar: 0 })}
      className="mx-auto mt-5 flex! min-h-11! w-fit px-4! text-base! text-soft!"
    >
      Volver a como se grabó
    </Button>
  );

  return (
    <div data-tone={tone} className="contents">
      <header className="flex min-w-0 items-center gap-2 [grid-area:top] flat:flex-wrap flat:gap-y-1.5 desk:gap-4">
        <button
          type="button"
          aria-label="Salir"
          onClick={leave}
          className="-mr-1 -ml-2.5 grid h-12 w-10 shrink-0 place-items-center rounded-xl flat:h-9"
        >
          <X aria-hidden className="size-6" />
        </button>
        <div className="min-w-0 flex-1 desk:flex desk:items-baseline desk:gap-4">
          <h1 className="truncate text-xl leading-tight font-semibold tracking-tight flat:text-base desk:text-2xl">
            {song.title}
          </h1>
          <p className="mt-1 font-mono text-[0.8125rem] leading-none whitespace-nowrap text-soft flat:mt-0.5 desk:mt-0 desk:text-base">
            {tab === "order" ? `${size} · ${minutes(seconds)}` : size}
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

      {tab === "order" && !empty && (
        <SongMap
          label="Así va a ir"
          song={built}
          chosen={chosen}
          on={tap}
          {...(sounding && { view, position: () => sounding.position() })}
          onPick={(index) => {
            pick({ chosen: index });
            if (sounding) listenFrom(leadIn(index));
          }}
        />
      )}
      {tab === "order" && empty && (
        <p className="grid h-(--row-most) place-items-center rounded-[0.6875rem] border-2 border-dashed border-line px-4 text-center text-soft [grid-area:map]">
          Tocá las partes de abajo en el orden en que van.
        </p>
      )}
      {tab === "parts" && (
        <SongMap
          label="Partes grabadas"
          song={source}
          chosen={part}
          on={tap}
          onPick={(index) => {
            const first = parts[index]?.bar ?? 0;
            pick({ bar: first });
            if (sounding) listenFrom(bars[first]?.start ?? 0);
          }}
        />
      )}

      {tab === "order" ? (
        <Panel
          key="order"
          title="Agregar una parte"
          hint={
            problem ??
            (order.length < LONGEST
              ? "Se suma después de la que está elegida arriba."
              : "No entran más partes.")
          }
        >
          <div className="palette">
            <SongMap
              label="Partes grabadas"
              song={source}
              on={tap}
              onPick={order.length < LONGEST ? (index) => edit(add(draft, index)) : undefined}
            />
          </div>
          {reset}
        </Panel>
      ) : (
        <Panel
          key="parts"
          title={name}
          tinted
          hint={
            problem ??
            (early > 0
              ? `Entra ${early === 1 ? "un golpe" : `${early} golpes`} antes: no se pierde el comienzo.`
              : "Tocá dónde empieza otra parte y cortá ahí.")
          }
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
          {reset}
        </Panel>
      )}

      {leaving ? (
        <div className="flex min-h-0 flex-col justify-center gap-2 [grid-area:controls] desk:flex-row desk:items-center desk:gap-3">
          <p className="text-center font-medium desk:flex-1 desk:text-left desk:text-xl">
            ¿Salir sin guardar los cambios?
          </p>
          <div className="grid flex-1 grid-cols-2 gap-2 flat:grid-cols-1 desk:h-full desk:flex-2 desk:gap-3">
            <LiveButton icon={Trash2} name="Salir sin guardar" onClick={onCancel} />
            <LiveButton
              lit
              icon={PencilLine}
              name="Seguir armando"
              onClick={() => setLeaving(false)}
            />
          </div>
        </div>
      ) : (
        <div className="grid min-h-0 auto-rows-fr grid-cols-4 gap-2 [grid-area:controls] flat:grid-cols-2 tight:gap-1.5 desk:grid-cols-8 desk:gap-3">
          {tab === "order" ? (
            <>
              <Tool icon={ArrowLeft} name="Antes" from={draft} to={move(draft, -1)} edit={edit} />
              <Tool icon={ArrowRight} name="Después" from={draft} to={move(draft, 1)} edit={edit} />
              <Tool icon={Repeat1} name="Una vez más" from={draft} to={again(draft)} edit={edit} />
              <Tool icon={Trash2} name="Quitar" from={draft} to={drop(draft)} edit={edit} />
            </>
          ) : (
            <>
              {starts && !sounding && part > 0 ? (
                <LiveButton
                  wide
                  icon={Merge}
                  name="Unir"
                  detail={`con ${parts[part - 1]?.name}`}
                  className="col-span-2"
                  {...press(() => edit(join(draft)))}
                />
              ) : (
                <LiveButton
                  wide
                  icon={Scissors}
                  name="Cortar acá"
                  detail={sounding ? "cuando cambie" : `compás ${bar + 1}`}
                  disabled={!sounding && cut(draft) === draft}
                  className="col-span-2"
                  {...press(cutNow)}
                />
              )}
              <LiveButton
                icon={PencilLine}
                name="Nombre"
                onClick={() => {
                  // Si siguiera sonando, al elegir el nombre ya sería otra parte.
                  pick({ bar });
                  stop();
                  setNaming(true);
                }}
              />
              <LiveButton
                icon={StepBack}
                name="Entra antes"
                detail={early > 0 ? `${early} de ${song.beatsPerBar}` : undefined}
                lit={early > 0}
                disabled={part === 0}
                {...press(() => edit(earlier({ ...draft, bar }, song.beatsPerBar)))}
              />
            </>
          )}
          <LiveButton
            icon={sounding ? Square : Play}
            name={cue ? (loading?.text ?? "Cargando") : sounding ? "Parar" : "Escuchar"}
            disabled={cue !== null || (empty && tab === "order")}
            // Espera al clic: es lo que el navegador acepta para empezar a sonar.
            {...tap(toggle)}
          />
          <LiveButton icon={Undo2} name="Deshacer" disabled={steps.length === 1} {...press(undo)} />
          <LiveButton
            wide
            lit
            icon={Check}
            name="Listo"
            disabled={empty}
            className="col-span-2"
            onClick={() => onDone({ parts, order })}
          />
        </div>
      )}
      {naming && (
        <PartName
          name={name}
          onName={(next) => edit(rename({ ...draft, bar }, next))}
          onClose={() => setNaming(false)}
        />
      )}
    </div>
  );
}

interface PanelProps {
  title: string;
  /** Con el color de la parte elegida. */
  tinted?: boolean;
  hint: string;
  children: ReactNode;
}

const Panel = ({ title, tinted, hint, children }: PanelProps) => (
  <section
    aria-label={title}
    className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[1.125rem] bg-deep inset-ring inset-ring-line [grid-area:panel]"
  >
    <header className="flex min-h-(--head) shrink-0 flex-col justify-center gap-0.5 border-b border-line px-4 py-2 desk:px-6.5">
      <h2
        className={`truncate text-lg leading-tight font-semibold flat:text-base desk:text-2xl ${tinted ? "text-bright" : ""}`}
      >
        {title}
      </h2>
      <p role="status" className="text-sm leading-tight text-pretty text-soft desk:text-base">
        {hint}
      </p>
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
  <LiveButton icon={icon} name={name} disabled={from === to} {...press(() => edit(to))} />
);
