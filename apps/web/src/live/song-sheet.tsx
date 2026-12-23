import { type ReactNode, useState } from "react";
import { type Notation, spell } from "../song/chords";
import { lasting, type Song } from "../song/demo";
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
    does: "Antes de empezar: qué partes van, en qué orden y cuántas veces. Al tocar, la app pasa sola de una a la otra.",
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
    name: "Bajar la banda",
    does: "Las pistas se van de a poco y queda el click, para seguir tocando ustedes solos.",
    known: "Fade",
  },
  {
    name: "Solo pad",
    does: "Si algo sale mal: se apaga la banda y queda sonando el pad, en el tono de la canción. Después tocás la parte por la que quieren volver, y entra contando.",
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
  /** No suena nada. Cambiar algo es abrir la canción de nuevo, y con la música andando no se puede. */
  quiet: boolean;
  /** Cambiar las partes y el orden. */
  onArrange: () => void;
  /** Corregir una canción cargada por ustedes. */
  onAdjust?: (() => void) | undefined;
  notation: Notation;
  onNotation: (notation: Notation) => void;
  /** Deja los volúmenes como vienen de fábrica. */
  onReset: () => void;
  onClose: () => void;
}

/** Los datos de la canción y cómo se maneja todo. No hace falta para tocar. */
export function SongSheet(props: SongSheetProps) {
  const { song, arranged, quiet, onArrange, onAdjust, notation, onNotation } = props;
  const { onReset, onClose } = props;
  const [reset, setReset] = useState(false);
  return (
    // El pedal sigue andando: mirar la ayuda no puede dejar a nadie sin manejar la canción.
    <Sheet title={song.title} detail={song.credits} onClose={onClose} letKeys>
      {(close) => (
        <>
          <Part title="Orden y partes">
            <p className="mb-3 text-soft">
              {`${arranged ? "Armado por ustedes" : "Como se grabó"}: ${song.sections.length} partes, ${minutes(lasting(song))}.`}
            </p>
            <Button
              disabled={!quiet}
              onClick={() => {
                close();
                onArrange();
              }}
              className="w-full min-h-12! text-base!"
            >
              {quiet ? "Cambiar el orden o las partes" : "Se cambia con la música en pausa"}
            </Button>
          </Part>

          {onAdjust && (
            <Part title="Tempo, tono, letra y pistas">
              <Button disabled={!quiet} onClick={onAdjust} className="w-full min-h-12! text-base!">
                {quiet ? "Corregir la canción" : "Se corrige con la música en pausa"}
              </Button>
            </Part>
          )}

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
            <Button
              disabled={reset}
              onClick={() => {
                onReset();
                setReset(true);
              }}
              className="w-full min-h-12! text-base!"
            >
              {reset ? "Listo: volumen original" : "Volver a los volúmenes originales"}
            </Button>
            <p role="status" className="mt-2 text-sm text-soft">
              No cambia por qué lado sale cada cosa.
            </p>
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
            <p className="mt-3 text-sm text-soft text-pretty">
              Los pedales de pasar páginas andan en el modo «Page Up / Page Down» o en el de
              flechas.
            </p>
          </Part>

          {/* Quien solo recibe la maqueta no tiene la pantalla «Acerca de». */}
          <p className="text-sm text-soft text-pretty">
            WorshipFlow es software libre (AGPL-3.0). Basado en LibreTracks, de Otoniel Pérez
            Velarde: github.com/otonielpv/LibreTracks
          </p>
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
