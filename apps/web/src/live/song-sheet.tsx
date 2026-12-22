import type { ReactNode } from "react";
import { type Notation, spell } from "../song/chords";
import type { Song } from "../song/demo";
import { Button } from "../ui/button";
import { Segments } from "../ui/segments";
import { Sheet } from "../ui/sheet";
import { minutes } from "../ui/time";
import { SHORTCUTS } from "./keys";

interface Help {
  name: string;
  does: string;
  /** Cómo se llama en Secuencias, para quien viene de ahí. */
  known?: string;
}

const HELP: readonly Help[] = [
  {
    name: "Orden",
    does: "Antes de empezar: qué partes van, en qué orden y cuántas veces. Al tocar va pasando sola.",
    known: "Arreglo",
  },
  {
    name: "Partes",
    does: "Está al lado de Orden. Si un corte no quedó bien, elegís vos dónde empieza cada parte y cómo se llama.",
    known: "Secciones",
  },
  {
    name: "Tocar una parte",
    does: "Va ahí cuando termina la que está sonando. Alcanza con un toque. Con «Saltar ya» no espera.",
    known: "Reordenar en Vivo",
  },
  {
    name: "Una vez más",
    does: "La parte se hace otra vez y después sigue. Es lo mismo que tocarla en el mapa.",
    known: "Loop en Vivo",
  },
  {
    name: "Repetir",
    does: "Da vueltas en la parte hasta que lo apagues.",
    known: "Loop Infinito",
  },
  {
    name: "Bajar pistas",
    does: "La banda se va de a poco y queda el click, para seguir tocando ustedes solos.",
    known: "Fade",
  },
  {
    name: "Solo pad",
    does: "Si algo sale mal: se apaga la banda y queda un colchón en el tono.",
  },
  {
    name: "Terminar",
    does: "Baja el volumen en cinco segundos. Mientras baja te podés arrepentir.",
  },
];

const VIEW_KEYS = [
  { label: "M", does: "Ver la mezcla" },
  { label: "P", does: "Ver los pads" },
];

interface SongSheetProps {
  song: Song;
  /** No va como se grabó. */
  arranged: boolean;
  /** Cambiar las partes y el orden. Sin esto está sonando, y ahora no se puede. */
  onArrange: (() => void) | undefined;
  notation: Notation;
  onNotation: (notation: Notation) => void;
  /** Deja la mezcla como viene de fábrica. */
  onReset: () => void;
  onClose: () => void;
}

/** Los datos de la canción y cómo se maneja todo. No hace falta para tocar. */
export function SongSheet(props: SongSheetProps) {
  const { song, arranged, onArrange, notation, onNotation, onReset, onClose } = props;
  const length = (song.sections.at(-1)?.end ?? 0) / song.timeline.sampleRate;
  return (
    <Sheet title={song.title} detail={song.credits} onClose={onClose}>
      {(close) => (
        <>
          <Part title="Orden y partes">
            <p className="mb-3 text-soft">
              {arranged ? "Armado por ustedes" : "Como se grabó"}: {song.sections.length} partes,{" "}
              {minutes(length)}.
            </p>
            <Button
              disabled={!onArrange}
              onClick={() => {
                close();
                onArrange?.();
              }}
              className="w-full min-h-12! text-base!"
            >
              {onArrange ? "Cambiar el orden o las partes" : "Se cambia con la canción frenada"}
            </Button>
          </Part>

          <Part title="Acordes">
            <Segments
              label="Cómo se escriben los acordes"
              options={(["letters", "latin"] as const).map((value) => ({
                value,
                name: ["C", "D", "E"].map((chord) => spell(chord, value)).join("  "),
              }))}
              value={notation}
              onChange={onNotation}
            />
          </Part>

          <Part title="Mezcla">
            <Button onClick={onReset} className="w-full min-h-12! text-base!">
              Volver a los volúmenes originales
            </Button>
          </Part>

          <Part title="Qué hace cada cosa">
            <p className="mb-3 text-sm text-soft">A la derecha, cómo se llama en Secuencias.</p>
            <dl className="space-y-3.5">
              {HELP.map(({ name, does, known }) => (
                <div key={name}>
                  <dt className="flex items-baseline justify-between gap-3 font-semibold">
                    {name}
                    {known && <span className="text-sm font-medium text-soft">{known}</span>}
                  </dt>
                  <dd className="mt-0.5 text-soft text-pretty">{does}</dd>
                </div>
              ))}
            </dl>
          </Part>

          <Part title="Con teclado o pedal">
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5">
              {[...SHORTCUTS, ...VIEW_KEYS].map(({ label, does }) => (
                <div key={label} className="contents">
                  <dt className="justify-self-start rounded-md bg-raised px-2 py-1 font-mono text-sm inset-ring inset-ring-line">
                    {label}
                  </dt>
                  <dd className="text-soft">{does}</dd>
                </div>
              ))}
            </dl>
          </Part>
        </>
      )}
    </Sheet>
  );
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h3 className="mb-2.5 text-lg font-semibold">{title}</h3>
    {children}
  </section>
);
