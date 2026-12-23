import { ClipboardPaste } from "lucide-react";
import { useState } from "react";
import { type Notation, plain } from "../song/chords";
import {
  type Block,
  type Pasted,
  proposed,
  readPasted,
  rewritten,
  type Words,
  withPasted,
  wordsOf,
  written,
} from "../song/lyrics";
import { type Recording, spanOf, startOf } from "../song/recording";
import { Button } from "../ui/button";
import { Sheet } from "../ui/sheet";
import { bars } from "../ui/time";
import { Card, Hint, SMALL } from "./card";
import { Hear } from "./hear";
import { LEAD, LinesSheet } from "./lines-sheet";
import type { Listen } from "./use-listen";
import type { Edit } from "./use-recording";

/** Con letra de ancho fijo y sin cortar los renglones: si no, los acordes se corren de su sílaba. */
const PAPER =
  "block w-full resize-none overflow-auto whitespace-pre rounded-xl bg-deep p-4 font-mono text-base leading-snug inset-ring inset-ring-line select-text placeholder:text-soft/70";

const isEmpty = ({ lines, chords }: Words) => lines.length === 0 && !chords.some(Boolean);

interface LyricsCardProps {
  recording: Recording;
  notation: Notation;
  edit: Edit;
  listen: Listen;
}

/** La letra y los acordes de cada parte: es lo que se lee al tocar. */
export function LyricsCard({ recording, notation, edit, listen }: LyricsCardProps) {
  const [pasting, setPasting] = useState(false);
  /** Lo que se pegó, aunque se cierre sin usarlo. */
  const [text, setText] = useState("");
  const [writing, setWriting] = useState<number | null>(null);
  const [timing, setTiming] = useState<number | null>(null);
  const { parts } = recording;
  const all = parts.map((_, index) => wordsOf(recording, index));
  const none = all.every(isEmpty);
  const shown = (words: Words) => {
    const [first] = words.lines;
    return (first ? plain(first.text).trim() : written(words, notation)) || "Sin letra";
  };
  return (
    <Card
      title="Letra y acordes"
      aside={
        !none && (
          <Button className={SMALL} onClick={() => setPasting(true)}>
            Pegar otra
          </Button>
        )
      }
    >
      {none ? (
        <>
          <Hint>
            Copiala de donde la tengan, con acordes o sin ellos. Se reparte sola en las partes, y
            después corregís lo que haga falta.
          </Hint>
          <Button icon={ClipboardPaste} className="w-full" onClick={() => setPasting(true)}>
            Pegar la letra
          </Button>
        </>
      ) : (
        <ul className="-my-1">
          {all.map((words, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: dos partes pueden ser iguales.
            <li key={index} className="border-line not-last:border-b">
              <button
                type="button"
                data-tone={parts[index]?.kind}
                aria-haspopup="dialog"
                onClick={() => setWriting(index)}
                className="flex min-h-12 w-full items-center gap-3 text-left"
              >
                <span aria-hidden className="h-6 w-1 shrink-0 rounded-full bg-bright" />
                <span className="w-[32%] shrink-0 truncate font-semibold">
                  {parts[index]?.name}
                </span>
                <span className="min-w-0 flex-1 truncate text-soft">{shown(words)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {pasting && (
        <PasteSheet
          recording={recording}
          text={text}
          onText={setText}
          onUse={(pasted, chosen) => {
            edit((now) => withPasted(now, pasted, chosen));
            setText("");
          }}
          listen={listen}
          onClose={() => setPasting(false)}
        />
      )}
      {writing !== null && (
        <WordsSheet
          recording={recording}
          part={writing}
          notation={notation}
          edit={edit}
          listen={listen}
          onTime={() => {
            listen.from(startOf(recording, spanOf(recording, writing)[0]) - LEAD, "renglones");
            setTiming(writing);
          }}
          onClose={() => setWriting(null)}
        />
      )}
      {timing !== null && writing === null && (
        <LinesSheet
          recording={recording}
          part={timing}
          edit={edit}
          listen={listen}
          onClose={() => {
            listen.stop();
            setTiming(null);
          }}
        />
      )}
    </Card>
  );
}

const EXAMPLE = `Verso 1
D            G
Primer renglón
A            D
Segundo renglón

Coro
…`;

/** Lo que se lee en la lista: el título y cómo empieza. */
const summary = ({ label, lines }: Block) => {
  const [first = ""] = lines;
  const start = plain(first).trim() || first.replace(/[[\]]/g, "");
  return label ? `${label}: ${start}` : start;
};

interface PasteSheetProps {
  recording: Recording;
  text: string;
  onText: (text: string) => void;
  onUse: (pasted: Pasted, chosen: readonly (number | null)[]) => void;
  listen: Listen;
  onClose: () => void;
}

/** Primero se pega todo junto, y después se mira qué va en cada parte. */
function PasteSheet({ recording, text, onText, onUse, listen, onClose }: PasteSheetProps) {
  const [pasted, setPasted] = useState<Pasted | null>(null);
  /** Lo que se eligió a mano. Lo demás se acomoda solo alrededor. */
  const [picked, setPicked] = useState<ReadonlyMap<number, number | null>>(new Map());
  if (!pasted) {
    return (
      <Sheet
        title="Pegar la letra"
        detail="Mantené el dedo en el recuadro y elegí Pegar. Los acordes pueden ir arriba de la letra o entre corchetes."
        onClose={onClose}
      >
        {() => (
          <div className="space-y-3">
            <textarea
              aria-label="Letra y acordes"
              value={text}
              rows={12}
              placeholder={EXAMPLE}
              autoCapitalize="sentences"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              wrap="off"
              onChange={(event) => onText(event.target.value)}
              className={PAPER}
            />
            <Button
              main
              disabled={!text.trim()}
              onClick={() => {
                setPicked(new Map());
                setPasted(readPasted(text));
              }}
              className="w-full"
            >
              Repartirla en las partes
            </Button>
          </div>
        )}
      </Sheet>
    );
  }
  const { blocks } = pasted;
  const chosen = proposed(pasted, recording, picked);
  const unused = blocks.filter((_, index) => !chosen.includes(index));
  return (
    <Sheet
      title="Qué va en cada parte"
      detail="Si no estás seguro, escuchala. Al cambiar una, las que siguen se acomodan."
      onClose={onClose}
    >
      {(close) => (
        <>
          <ul className="space-y-4">
            {recording.parts.map(({ name, kind, bar }, index) => {
              const button = `pegar ${index}`;
              const block = chosen[index] ?? null;
              return (
                <li key={bar} data-tone={kind} className="flex items-end gap-2">
                  <Hear
                    name={button}
                    label={`Escuchar ${name}`}
                    listen={listen}
                    onPlay={() => listen.from(startOf(recording, bar), button)}
                  />
                  <label className="min-w-0 flex-1">
                    <span className="mb-1.5 flex justify-between gap-3">
                      <span className="truncate font-semibold text-pale">{name}</span>
                      <span className="shrink-0 text-sm text-soft">{lasts(recording, index)}</span>
                    </span>
                    <select
                      value={block ?? ""}
                      onChange={({ target: { value } }) =>
                        setPicked(new Map(picked).set(index, value ? Number(value) : null))
                      }
                      className={`h-11 w-full truncate rounded-xl bg-raised px-3 text-base inset-ring inset-ring-line ${block === null ? "text-soft" : ""}`}
                    >
                      <option value="">
                        {isEmpty(wordsOf(recording, index)) ? "Sin letra" : "Dejar la que tiene"}
                      </option>
                      {blocks.map((one, at) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: el texto ya no cambia.
                        <option key={at} value={at}>
                          {summary(one)}
                        </option>
                      ))}
                    </select>
                  </label>
                </li>
              );
            })}
          </ul>
          {unused.length > 0 && (
            <p data-tone="careful" className="text-[0.9375rem] leading-snug text-bright">
              {`Quedó sin usar: ${unused.map(summary).join(" · ")}`}
            </p>
          )}
          <div className="grid gap-2">
            <Button
              main
              disabled={chosen.every((block) => block === null)}
              onClick={() => {
                onUse(pasted, chosen);
                close();
              }}
            >
              Usar así
            </Button>
            <Button onClick={() => setPasted(null)}>Volver al texto</Button>
          </div>
        </>
      )}
    </Sheet>
  );
}

const lasts = (recording: Recording, part: number) => {
  const [from, to] = spanOf(recording, part);
  return bars(to - from);
};

/** Con espacios que no se cortan, para que se lea en un solo renglón. */
const EXAMPLE_BARS = {
  letters: "D\u00a0|\u00a0G\u00a0A",
  latin: "Re\u00a0|\u00a0Sol\u00a0La",
} satisfies Record<Notation, string>;

interface WordsSheetProps {
  recording: Recording;
  part: number;
  notation: Notation;
  edit: Edit;
  listen: Listen;
  /** Marcar cuándo entra cada renglón. */
  onTime: () => void;
  onClose: () => void;
}

/** La letra de una parte, para corregirla. Como todo lo demás, queda guardada al salir. */
function WordsSheet(props: WordsSheetProps) {
  const { recording, part, notation, edit, listen, onTime, onClose } = props;
  const { name = "", bar = 0 } = recording.parts[part] ?? {};
  const [before] = useState(() => written(wordsOf(recording, part), notation));
  const [text, setText] = useState(before);
  const twins = recording.parts.filter((other) => other.name === name).length > 1;
  return (
    <Sheet
      title={name}
      detail={`Los acordes van arriba de la letra. Si no canta nadie, separá los compases con una barra: ${EXAMPLE_BARS[notation]}.`}
      onClose={() => {
        if (text !== before) edit((now) => rewritten(now, part, text));
        onClose();
      }}
    >
      {(close) => (
        <div className="space-y-3">
          <div className="flex items-center gap-3">
            <Hear
              name="letra"
              label={`Escuchar ${name}`}
              listen={listen}
              onPlay={() => listen.from(startOf(recording, bar), "letra")}
            />
            <span className="text-soft">{lasts(recording, part)}</span>
            {text !== before && (
              <Button className={`${SMALL} ml-auto`} onClick={() => setText(before)}>
                Deshacer
              </Button>
            )}
          </div>
          <textarea
            aria-label={`Letra y acordes de ${name}`}
            value={text}
            rows={Math.min(14, Math.max(6, before.split("\n").length + 1))}
            autoCapitalize="sentences"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            wrap="off"
            onChange={(event) => setText(event.target.value)}
            className={PAPER}
          />
          {twins && <Hint>{`Los otros ${name} que digan lo mismo cambian con este.`}</Hint>}
          <div className="grid gap-2 pt-1">
            <Button main onClick={close}>
              Listo
            </Button>
            {/[a-zñáéíóú]{3}/i.test(text) && (
              <Button
                onClick={() => {
                  onTime();
                  close();
                }}
              >
                Marcar cuándo entra cada renglón
              </Button>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
}
