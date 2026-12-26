import { Copy, Minus, PencilLine, Plus, Split, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Hint, SMALL } from "../adjust/card";
import { Paper } from "../adjust/paper";
import { PartName } from "../live/part-name";
import { type Notation, plain, spell } from "../song/chords";
import { isSung } from "../song/lyrics";
import {
  type LaidPiece,
  LENGTHS,
  laidOut,
  playersAt,
  type Score,
  type Strength,
  split,
  strengthsOf,
} from "../song/score";
import { pieceText } from "../song/sheet";
import { colorsIn } from "../song/tone";
import { Button } from "../ui/button";
import { Labelled } from "../ui/labelled";
import { Segments } from "../ui/segments";
import { Sheet } from "../ui/sheet";
import { bars as countBars } from "../ui/time";
import type { Change } from "../ui/use-draft";
import { BarEditor } from "./bar-editor";
import { PLAYERS } from "./compose";
import {
  barred,
  type Draft,
  dropped,
  forced,
  lengthened,
  named,
  paired,
  repeated,
  reworded,
  separated,
  shortened,
  timesOf,
} from "./draft";
import { FORCES, Force, STRENGTHS } from "./force";

type View = "bars" | "text";

interface PieceSheetProps {
  draft: Draft;
  /** En qué lugar del orden está. */
  at: number;
  change: Change<Draft>;
  notation: Notation;
  /** Ya no entran más. */
  full: boolean;
  onClose: () => void;
}

/** Una parte: con cuánta fuerza se toca, y qué acorde va en cada compás. */
export function PieceSheet({ draft, at, change, notation, full, onClose }: PieceSheetProps) {
  const { score } = draft;
  const piece = score.order[at]?.piece ?? 0;
  const laid = laidOut(score)[piece] as LaidPiece;
  const lender = laid.from === null ? undefined : score.pieces[laid.from]?.name;
  const force = strengthsOf(score)[at] as Strength;
  const times = timesOf(score, piece);
  const [view, setView] = useState<View>(laid.bars === 0 || laid.silent ? "text" : "bars");
  const [renaming, setRenaming] = useState(false);
  const { name } = laid;
  return (
    <>
      <Sheet
        title={name}
        detail={
          times > 1
            ? `Se toca ${times} veces: los acordes y la letra cambian en todas.`
            : countBars(laid.bars)
        }
        onClose={onClose}
      >
        {(close) => (
          <div className="space-y-6">
            <Labelled name={`Esta vez: ${FORCES[force].toLowerCase()}`}>
              <Segments
                label="Con cuánta fuerza"
                options={STRENGTHS.map((one) => ({
                  value: `${one}`,
                  name: FORCES[one],
                  picture: <Force value={one} className="justify-center" />,
                }))}
                value={`${force}`}
                onChange={(value) => change((now) => forced(now, at, Number(value) as Strength))}
              />
              <Who score={score} force={force} />
            </Labelled>
            <div className="space-y-4">
              <Segments
                label="Cómo corregirla"
                options={[
                  { value: "bars", name: "Por compás" },
                  { value: "text", name: "Como texto" },
                ]}
                value={view}
                onChange={setView}
              />
              {lender && <Hint>{`No traía acordes: lleva los de ${lender}.`}</Hint>}
              {view === "bars" ? (
                <Bars draft={draft} piece={piece} laid={laid} change={change} notation={notation} />
              ) : (
                <Text
                  // Con otra letra pegada o separada de las demás, es otro texto.
                  key={piece}
                  laid={laid}
                  notation={notation}
                  onText={(text) => change((now) => reworded(now, piece, text))}
                />
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 border-t border-line pt-5">
              <Button
                icon={Copy}
                className={SMALL}
                disabled={full}
                onClick={() => {
                  change((now) => repeated(now, at));
                  close();
                }}
              >
                Repetirla
              </Button>
              <Button
                icon={PencilLine}
                className={SMALL}
                aria-haspopup="dialog"
                onClick={() => setRenaming(true)}
              >
                Nombre y color
              </Button>
              {times > 1 && (
                <Button
                  icon={Split}
                  className={SMALL}
                  onClick={() => change((now) => separated(now, at))}
                >
                  Que sea distinta
                </Button>
              )}
              <Button
                icon={Trash2}
                className={SMALL}
                onClick={() => {
                  // Se cierra antes: en su lugar queda la que sigue.
                  onClose();
                  change((now) => dropped(now, at));
                }}
              >
                Sacarla
              </Button>
            </div>
            <Button main onClick={close} className="w-full">
              Listo
            </Button>
          </div>
        )}
      </Sheet>
      {renaming && (
        <PartName
          name={name}
          colors={colorsIn(score.pieces)}
          onName={(name, color) => change((now) => named(now, piece, name, color))}
          onClose={() => setRenaming(false)}
        />
      )}
    </>
  );
}

/** Quiénes tocan con esa fuerza. Ocupa siempre lo mismo, para que lo de abajo no se corra. */
function Who({ score, force }: { score: Score; force: Strength }) {
  const playing = playersAt(score, force);
  const nobody = playing.length === 0;
  const names = playing.map((who) => PLAYERS[who].name.toLowerCase());
  const all = playing.length === score.band.length && playing.length > 1;
  return (
    <p
      data-tone={nobody ? "careful" : undefined}
      className={`mt-2 min-h-10 text-sm leading-5 ${nobody ? "text-bright" : "text-soft"}`}
    >
      {nobody
        ? "Así no toca ninguno de los que elegiste: queda el click solo."
        : all
          ? "Tocan todos."
          : `${names.length > 1 ? "Tocan" : "Toca"} ${LIST.format(names)}.`}
    </p>
  );
}

const LIST = new Intl.ListFormat("es");

interface BarsProps {
  draft: Draft;
  piece: number;
  laid: LaidPiece;
  change: Change<Draft>;
  notation: Notation;
}

/** Cada renglón con sus compases. Se toca uno y se le cambia el acorde. */
function Bars({ draft, piece, laid, change, notation }: BarsProps) {
  const [chosen, setChosen] = useState<{ row: number; bar: number } | null>(null);
  const { rows } = laid;
  const value = chosen && rows[chosen.row]?.bars[chosen.bar];
  const pressed = useRef<HTMLButtonElement>(null);
  const place = chosen && `${chosen.row} ${chosen.bar}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: al elegir otro, no tiene que quedar tapado.
  useEffect(() => {
    pressed.current?.scrollIntoView({ block: "nearest" });
  }, [place]);
  if (rows.length === 0) {
    return <Hint>Todavía no tiene nada. Escribila en «Como texto», y acá se acomoda.</Hint>;
  }
  const lengths = new Set(rows.filter(({ text }) => isSung(text)).map(({ bars }) => bars.length));
  const [only] = lengths;
  let before = 0;
  return (
    <>
      <ol className="space-y-5">
        {rows.map(({ text, bars }, row) => {
          const first = before;
          before += bars.length;
          const words = plain(text).trim();
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: dos renglones pueden decir lo mismo.
            <li key={row} className="space-y-1.5">
              <div className="flex items-center gap-1">
                <p className="min-w-0 flex-1 truncate text-[0.9375rem] text-soft">
                  {words || "Sin letra"}
                </p>
                <Step
                  icon={Minus}
                  label={`Un compás menos en ${words || "este renglón"}`}
                  disabled={bars.length <= 1}
                  onClick={() => change((now) => shortened(now, piece, row))}
                />
                <Step
                  icon={Plus}
                  label={`Un compás más en ${words || "este renglón"}`}
                  onClick={() => change((now) => lengthened(now, piece, row))}
                />
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {bars.map((bar, index) => {
                  const on = chosen?.row === row && chosen.bar === index;
                  const names = split(bar).map((one) => spell(one, notation));
                  return (
                    <button
                      // biome-ignore lint/suspicious/noArrayIndexKey: los compases son su lugar.
                      key={index}
                      ref={on ? pressed : undefined}
                      type="button"
                      aria-pressed={on}
                      aria-label={`Compás ${first + index + 1}: ${names.join(" ") || "sigue igual"}`}
                      onClick={() => setChosen(on ? null : { row, bar: index })}
                      className={`key flex min-h-12 scroll-mt-4 scroll-mb-64 flex-wrap items-center justify-center gap-x-1.5 rounded-lg px-1 leading-tight font-semibold tracking-tight aria-pressed:key-lit ${names.length > 1 ? "text-sm" : ""}`}
                    >
                      {names.length > 0 ? (
                        names.map((name, at) => (
                          // biome-ignore lint/suspicious/noArrayIndexKey: el mismo acorde puede ir dos veces.
                          <span key={at}>{name}</span>
                        ))
                      ) : (
                        <span className="opacity-40">·</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ol>
      {lengths.size > 0 && (
        <Labelled name="Compases por renglón, en esta parte">
          <Segments
            label="Compases por renglón, en esta parte"
            options={LENGTHS.map((length) => ({ value: `${length}`, name: `${length}` }))}
            value={lengths.size === 1 ? `${only}` : ""}
            onChange={(value) => {
              setChosen(null);
              change((now) => paired(now, piece, Number(value)));
            }}
          />
        </Labelled>
      )}
      {chosen && value !== undefined && value !== null && (
        <BarEditor
          key={place}
          value={value}
          name={`Compás ${rows.slice(0, chosen.row).reduce((sum, { bars }) => sum + bars.length, 1) + chosen.bar}`}
          score={draft.score}
          notation={notation}
          onChange={(chords) => change((now) => barred(now, piece, chosen.row, chosen.bar, chords))}
          onClose={() => setChosen(null)}
        />
      )}
    </>
  );
}

interface StepProps {
  icon: typeof Plus;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}

const Step = ({ icon: Icon, label, disabled, onClick }: StepProps) => (
  <button
    type="button"
    aria-label={label}
    disabled={disabled}
    onClick={onClick}
    className="-my-1.5 grid size-11 shrink-0 place-items-center rounded-lg text-soft disabled:opacity-30"
  >
    <Icon aria-hidden className="size-4.5" />
  </button>
);

interface TextProps {
  laid: LaidPiece;
  notation: Notation;
  onText: (text: string) => void;
}

/** La misma parte, como se escribe en papel. Se lee de nuevo al dejar de escribir. */
function Text({ laid, notation, onText }: TextProps) {
  const [before] = useState(() => (laid.silent ? words(laid) : pieceText(laid, notation)));
  const [text, setText] = useState(before);
  const latest = useRef({ text, onText });
  latest.current = { text, onText };
  const read = useRef(before);
  useEffect(
    () => () => {
      const { text, onText } = latest.current;
      if (text !== read.current) onText(text);
    },
    [],
  );
  const [first, second] = notation === "latin" ? ["Re", "Sol La"] : ["D", "G A"];
  return (
    <div className="space-y-3">
      <Paper
        label={`Letra y acordes de ${laid.name}`}
        value={text}
        rows={Math.min(12, Math.max(6, before.split("\n").length + 1))}
        onChange={setText}
      />
      <Hint>
        {`Los acordes van arriba de la letra. Si no canta nadie, separá los compases con una barra: ${first}\u00a0|\u2060\u00a0${second.replace(" ", "\u00a0")}.`}
      </Hint>
    </div>
  );
}

const words = ({ rows }: LaidPiece) => rows.map(({ text }) => plain(text)).join("\n");
