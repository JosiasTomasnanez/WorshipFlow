import { LogOut } from "lucide-react";
import { type ReactNode, useState } from "react";
import type { Song } from "../song/demo";
import type { Manner } from "../song/manner";
import {
  type Mine,
  PACES,
  type Pace,
  type Share,
  savedMine,
  saveMine,
  slower,
} from "../song/rehearsal";
import { Segments } from "../ui/segments";
import { TouchButton } from "../ui/touch-button";
import type { Mix } from "./mix";
import { playable, withMine } from "./rehearsal-mix";

/** Lo que tiene de distinto ensayar una canción. */
export interface Rehearsal {
  pace: Pace;
  /** Cómo va cuando se la toca de verdad. */
  usual: Manner;
  /** El tempo de la grabación. */
  recorded: number;
  onPace: (pace: Pace) => void;
  /** A dónde se sale, si no hay una pantalla de antes. */
  back: string;
}

const SHARES: readonly { value: Share; name: string }[] = [
  { value: "none", name: "No" },
  { value: "low", name: "Bajito" },
  { value: "all", name: "Normal" },
  { value: "alone", name: "Solo" },
];

interface RehearsalPanelProps {
  song: Song;
  rehearsal: Rehearsal;
  mix: Mix;
  onMix: (mix: Mix) => void;
  /** No suena nada: se la puede abrir de nuevo, más lenta. */
  quiet: boolean;
  /** Todavía sin cargar no va: ya está al lado del que la carga. */
  onExit?: (() => void) | undefined;
}

/** Para ensayar en casa: qué toca uno, cómo lo oye, y más lento. */
export function RehearsalPanel(props: RehearsalPanelProps) {
  const { song, rehearsal, mix, onMix, quiet, onExit } = props;
  const { pace, usual, recorded, onPace } = rehearsal;
  const [mine, setMine] = useState(savedMine);
  const families = playable(mix);
  const chosen = families.filter(({ id }) => mine.kinds.includes(id));
  const change = (next: Mine) => {
    onMix(withMine(mix, mine, next));
    setMine(next);
    saveMine(next);
  };
  const toggle = (id: string) => {
    const on = mine.kinds.includes(id);
    const kinds = on ? mine.kinds.filter((kind) => kind !== id) : [...mine.kinds, id];
    change({ ...mine, kinds });
  };
  // Cerca del mínimo dos pueden dar lo mismo.
  const paces = PACES.filter(
    (one, at) => at === 0 || slower(usual, one).speed < slower(usual, PACES[at - 1] as Pace).speed,
  );
  const tempo = (one: Pace) => Math.round(recorded * slower(usual, one).speed);
  return (
    <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain p-3.5 scrollbar-none flat:grid-cols-2 flat:gap-2.5 flat:p-2.5 tight:gap-2.5 tight:p-2.5 desk:grid-cols-2 desk:gap-6 desk:p-6">
      {families.length > 0 ? (
        <>
          <Field name="¿Qué tocás?" className={WHOLE}>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(6.25rem,1fr))] gap-2 flat:grid-cols-[repeat(auto-fill,minmax(5.25rem,1fr))] flat:gap-1.5 tight:gap-1.5 desk:grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]">
              {families.map(({ id, name }) => {
                const on = mine.kinds.includes(id);
                return (
                  <TouchButton
                    key={id}
                    means={`${name} ${on}`}
                    aria-pressed={on}
                    onTap={() => toggle(id)}
                    className="key min-h-11 rounded-xl px-2 font-semibold tracking-tight aria-pressed:key-lit tiny:min-h-9 desk:min-h-13 desk:text-lg"
                  >
                    {name}
                  </TouchButton>
                );
              })}
            </div>
          </Field>
          <Field name="¿Querés oírlo en la pista?">
            <Segments
              label="Cómo se oye lo que tocás"
              options={SHARES}
              value={mine.share}
              onChange={(share) => change({ ...mine, share })}
              disabled={chosen.length === 0}
              className="*:px-1.5"
            />
          </Field>
        </>
      ) : (
        <p className={`text-soft text-pretty ${WHOLE}`}>
          Esta canción no trae los instrumentos por separado: no se puede sacar lo que tocás.
        </p>
      )}
      <Field name="Más lento" detail={song.beatsPerBar > 0 && paceText(tempo(pace), tempo(1))}>
        <Segments
          label="Qué tan lento"
          options={paces.map((one) => ({
            value: `${one}`,
            name: `${Math.round(one * 100)}\u00a0%`,
          }))}
          value={`${pace}`}
          onChange={(value) => onPace(Number(value) as Pace)}
          disabled={!quiet}
          className="*:px-1.5"
        />
      </Field>
      {onExit && (
        <TouchButton
          means="salir"
          onTap={onExit}
          className={`key flex min-h-11 items-center justify-center gap-2.5 rounded-xl px-4 font-semibold tracking-tight tiny:min-h-9 desk:min-h-13 desk:justify-self-start desk:px-6 desk:text-lg ${WHOLE}`}
        >
          <LogOut aria-hidden className="size-5 shrink-0" />
          Salir del ensayo
        </TouchButton>
      )}
      <p className={`text-sm leading-snug text-soft text-pretty desk:text-base ${WHOLE}`}>
        {quiet
          ? "La primera vez que la pongas más lenta tarda un poco en prepararse. Nada de esto cambia cómo suena cuando tocan."
          : "Para cambiar el tempo, poné pausa. Con «Repetir», la parte vuelve a empezar hasta que lo apagues."}
      </p>
    </div>
  );
}

const paceText = (now: number, usual: number) =>
  now === usual ? `a ${now}, como va` : `a ${now} en vez de ${usual}`;

/** Donde sobra ancho van de a dos, y esto lo ocupa todo. */
const WHOLE = "flat:col-span-2 desk:col-span-2";

interface FieldProps {
  name: string;
  detail?: string | false;
  className?: string;
  children: ReactNode;
}

const Field = ({ name, detail, className = "", children }: FieldProps) => (
  <div className={`min-w-0 space-y-2 flat:space-y-1.5 tight:space-y-1.5 ${className}`}>
    <p className="flex items-baseline justify-between gap-3 text-[0.9375rem] leading-tight text-soft desk:justify-start desk:text-base">
      {name}
      {detail && <span className="font-mono text-[0.8125rem]">{detail}</span>}
    </p>
    {children}
  </div>
);
