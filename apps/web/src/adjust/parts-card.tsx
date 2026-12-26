import { Ear, ListOrdered, MoveHorizontal, Scissors } from "lucide-react";
import { useMemo, useState } from "react";
import { glance } from "../home/glance";
import { PartName } from "../live/part-name";
import { arrangeAt } from "../live/parts-screen";
import { OrderSheet } from "../setlist/order-sheet";
import { added, offered, retitled, without } from "../song/arrangements";
import type { ChangeOrders } from "../song/orders";
import {
  arrangementsOf,
  named,
  type Outlines,
  type PartsSource,
  type Recording,
  rearranged,
  renamed,
  repainted,
  spanOf,
  startOf,
} from "../song/recording";
import { newId } from "../song/setlist";
import { calledBy, isUnnamed } from "../song/suggest";
import { colorsIn, toneOf } from "../song/tone";
import { Button } from "../ui/button";
import { bars as countBars, minutes } from "../ui/time";
import { Card, Hint, SMALL } from "./card";
import { EndsSheet } from "./ends-sheet";
import { Hear } from "./hear";
import type { Listen } from "./use-listen";
import { useNaming } from "./use-naming";
import type { Edit } from "./use-recording";

const SOURCES: Record<PartsSource, string> = {
  voice:
    "Las anuncia la voz guía. Escuchá qué dice cada vez y fijate que el nombre esté bien. Si lo cambiás, vale para todas las veces que lo dice.",
  ear: "Se cortó donde entran y salen instrumentos. Escuchá cada una y ponele nombre. Si algún corte no quedó bien, movelo.",
  hand: "Así las cortaron ustedes.",
};

/** Las letras que entran al lado de los compases, con dos partes por renglón. */
const LONG = 14;

interface PartsCardProps {
  recording: Recording;
  /** El dibujo de cada pista, o `null` si todavía no llegó. */
  outlines: Outlines | null;
  edit: Edit;
  listen: Listen;
}

/** Las partes de la canción: cómo se llaman y de qué color van. Y desde dónde y hasta dónde va. */
export function PartsCard({ recording, outlines, edit, listen }: PartsCardProps) {
  const { id, parts, partsSource, spoken } = recording;
  const [naming, setNaming] = useState<number | null>(null);
  const [trimming, setTrimming] = useState(false);
  const [ordering, setOrdering] = useState(false);
  const { forms } = useMemo(() => glance(recording), [recording]);
  const [, ...others] = offered(forms);
  const reorder = (change: ChangeOrders) =>
    edit((now) => rearranged(now, change(arrangementsOf(now))));
  const arrange = (order: string | undefined) => {
    location.hash = arrangeAt(id, order);
  };
  const lasts = startOf(recording, recording.bars) - startOf(recording, 0);
  const byVoice = partsSource === "voice";
  const names = byVoice ? calledBy(spoken) : parts.map(({ name }) => name);
  const colors = colorsIn(byVoice ? spoken : parts);
  const detail = (index: number) => {
    if (!byVoice) {
      const [from, to] = spanOf(recording, index);
      return countBars(to - from);
    }
    const times = spoken[index]?.said.length ?? 0;
    return times === 1 ? "una vez" : `${times} veces`;
  };
  const hear = (index: number, name: string) => {
    const [phrase] = spoken[index]?.said ?? [];
    if (byVoice && phrase) return listen.say(phrase, name);
    listen.from(startOf(recording, parts[index]?.bar ?? 0), name);
  };
  const unnamed = names.filter(isUnnamed).length;
  /** De a dos por renglón, uno así se partiría en tres. */
  const long = names.some((name) => name.length > LONG);
  return (
    <Card
      title="Partes"
      alert={
        unnamed > 0
          ? unnamed === 1
            ? "A una parte le falta el nombre."
            : `A ${unnamed} partes les falta el nombre.`
          : undefined
      }
      aside={
        <a href={`#partes/${id}`} className={`key inline-flex items-center gap-2 ${SMALL}`}>
          <Scissors aria-hidden className="size-4.5" />
          Cortar y ordenar
        </a>
      }
    >
      <Hint>{SOURCES[partsSource]}</Hint>
      {byVoice && <NamingBar recording={recording} unnamed={unnamed} edit={edit} listen={listen} />}
      <ul className={`grid gap-2 sm:grid-cols-2 lg:grid-cols-1 ${long ? "" : "xl:grid-cols-2"}`}>
        {names.map((name, index) => {
          const button = `parte ${index}`;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: dos partes pueden llamarse igual.
            <li key={index} className="flex gap-2">
              <Hear
                name={button}
                label={name ? `Escuchar ${name}` : "Escuchar"}
                listen={listen}
                onPlay={() => hear(index, button)}
              />
              <button
                type="button"
                data-tone={name && toneOf({ name, color: colors.get(name) })}
                aria-haspopup="dialog"
                onClick={() => setNaming(index)}
                className="clip flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl px-3.5 text-left"
              >
                <span
                  className={`py-1 leading-tight font-semibold wrap-anywhere ${name ? "" : "text-soft"}`}
                >
                  {name || "No es una parte"}
                </span>
                <span className="shrink-0 text-sm opacity-75">{detail(index)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
        <span className="text-soft">{`Dura ${minutes(lasts)}`}</span>
        <Button
          icon={MoveHorizontal}
          className={SMALL}
          aria-haspopup="dialog"
          disabled={!outlines}
          onClick={() => setTrimming(true)}
        >
          Principio y final
        </Button>
      </div>
      <div className="-mt-1 flex items-center justify-between gap-3">
        <span className="line-clamp-2 min-w-0 leading-snug text-soft">
          {others.length > 0 ? others.map(({ name }) => name).join(", ") : "Un solo orden"}
        </span>
        <Button
          icon={ListOrdered}
          className={`${SMALL} shrink-0`}
          aria-haspopup="dialog"
          onClick={() => setOrdering(true)}
        >
          Otros órdenes
        </Button>
      </div>
      {trimming && outlines && (
        <EndsSheet
          recording={recording}
          outlines={outlines}
          edit={edit}
          listen={listen}
          onClose={() => setTrimming(false)}
        />
      )}
      {ordering && (
        <OrderSheet
          detail="Al tocarla o en cada repertorio, eligen en cuál va."
          forms={forms}
          onArrange={arrange}
          onAdd={(name) => {
            const order = newId();
            reorder((all) => added(all, { id: order, name }));
            arrange(order);
          }}
          onRename={(order, name) => reorder((all) => retitled(all, order, name))}
          onRemove={(order) => reorder((all) => without(all, order))}
          onClose={() => setOrdering(false)}
        />
      )}
      {naming !== null && (
        <PartName
          name={isUnnamed(names[naming] ?? "") ? "" : (names[naming] ?? "")}
          colors={colors}
          onName={(name, color) =>
            edit((now) => {
              const next = byVoice
                ? named(now, naming, name)
                : renamed(now, new Map([[naming, name]]));
              return repainted(next, name, color);
            })
          }
          {...(byVoice && { onNone: () => edit((now) => named(now, naming, "")) })}
          onClose={() => setNaming(null)}
        />
      )}
    </Card>
  );
}

interface NamingBarProps extends Pick<PartsCardProps, "recording" | "edit" | "listen"> {
  unnamed: number;
}

/** Que la app escuche cómo se llama cada parte. Al cargar la canción ya se hizo, si se pudo. */
function NamingBar({ recording, unnamed, edit, listen }: NamingBarProps) {
  const { state, start, cancel } = useNaming(recording, edit);
  if (state.step === "working") {
    return (
      <div className="flex min-h-11 items-center gap-4">
        <div role="status" className="min-w-0 flex-1 space-y-2">
          <p className="leading-snug text-soft">Escuchando la voz guía</p>
          <span className="block h-1.5 overflow-hidden rounded-full bg-white/10">
            <span
              className="block size-full origin-left rounded-full bg-bright transition-transform duration-200"
              style={{ transform: `scaleX(${state.part})` }}
            />
          </span>
        </div>
        <Button className={SMALL} onClick={cancel}>
          Cancelar
        </Button>
      </div>
    );
  }
  const told = {
    idle: null,
    failed: "No se pudo. Conectate a internet y probá de nuevo, o poneles nombre vos.",
    done: resultOf(state.step === "done" ? state.found : 0, unnamed),
  }[state.step];
  return (
    <>
      <p role="status" className="leading-snug text-soft empty:hidden">
        {told}
      </p>
      {unnamed > 0 && state.step !== "done" && (
        <Button
          icon={Ear}
          className={SMALL}
          onClick={() => {
            listen.stop();
            void start();
          }}
        >
          Que las nombre la app
        </Button>
      )}
    </>
  );
}

function resultOf(found: number, unnamed: number): string {
  if (found === 0) return "No se entendió cómo se llaman. Escuchalas y poneles nombre vos.";
  const rest = unnamed > 0 ? " Las otras no se entienden bien: poneles nombre vos." : "";
  return `${found === 1 ? "Entendió una." : `Entendió ${found}.`} Fijate que estén bien.${rest}`;
}
