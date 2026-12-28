import { Guitar, LogOut } from "lucide-react";
import { type ComponentProps, type ReactNode, useState } from "react";
import { LongText, SOURCE } from "../about";
import { Field } from "../adjust/field";
import { NotesPart } from "../live/notes-part";
import { type Notation, spell } from "../song/chords";
import type { Reading } from "../song/reading";
import { Tuner } from "../tuner/tuner";
import { Button } from "../ui/button";
import { ReadingChoice } from "../ui/reading-choice";
import { Segments } from "../ui/segments";
import { Sheet } from "../ui/sheet";
import { Switch } from "../ui/switch";
import { FRETS } from "./capo";
import type { Follower } from "./follower";
import { keepName, myName } from "./me";
import { fillScreen, type Screen, useWhole } from "./projection";
import { LONGEST_NAME } from "./wire";

interface OwnSheetProps {
  follower: Follower;
  /** Para pasar al repertorio, si se está tocando uno. */
  tabs: ReactNode;
  screen: Screen;
  onScreen: (screen: Screen) => void;
  notation: Notation;
  onNotation: (notation: Notation) => void;
  reading: Reading;
  onReading: (reading: Reading) => void;
  /** En qué traste va la cejilla, si la canción tiene acordes. `key` es el tono en el que suena. */
  capo: { fret: number; key: string; shape: string; onChange: (fret: number) => void } | null;
  /** Lo que se anotó en cada parte, si hay una canción. */
  notes: ComponentProps<typeof NotesPart> | null;
  /** Adentro de la app, para dejar de mirar. */
  onLeave: (() => void) | undefined;
  onClose: () => void;
}

const FRET_NAMES = Array.from({ length: FRETS + 1 }, (_, fret) => ({
  value: String(fret),
  name: fret === 0 ? "No" : String(fret),
}));

/** Lo que es de quien mira, y no cambia nada en las demás pantallas. */
export function OwnSheet(props: OwnSheetProps) {
  const { follower, tabs, screen, onScreen, notation, onNotation, capo, onLeave, onClose } = props;
  const { reading, onReading, notes } = props;
  const { may, wishes } = follower.you;
  const [tuning, setTuning] = useState(false);
  return (
    <Sheet
      title="Mi pantalla"
      detail="Lo que cambies acá se ve solo acá."
      onClose={onClose}
      letKeys
    >
      {() => (
        <>
          {tabs}
          <Part title="Qué se ve">
            <Segments<Screen>
              label="Qué se ve"
              options={[
                { value: "band", name: "Todo" },
                { value: "lyrics", name: "Letra" },
                { value: "choir", name: "Coristas" },
              ]}
              value={screen}
              onChange={onScreen}
            />
            <p className="mt-2 text-sm text-soft text-pretty">
              «Letra» es para proyectarle a la gente: grande, sin acordes y en fondo negro.
              «Coristas» suma en qué parte van y cómo empieza lo que sigue.
            </p>
          </Part>
          {capo && (
            <Part title="Cejilla">
              <Segments
                label="En qué traste va la cejilla"
                options={FRET_NAMES}
                value={String(capo.fret)}
                onChange={(fret) => capo.onChange(Number(fret))}
                className="*:px-0"
              />
              <p className="mt-2 text-sm text-soft text-pretty">
                {capo.fret === 0
                  ? "Para guitarra: elegí el traste, y los acordes se escriben para tocarlos así."
                  : `Suena en ${spell(capo.key, notation)}, y los acordes son los de ${spell(capo.shape, notation)}. Queda así para esta canción.`}
              </p>
            </Part>
          )}

          {screen === "band" && (
            <Part title="Letra y acordes">
              <ReadingChoice
                reading={reading}
                onReading={onReading}
                notation={notation}
                onNotation={onNotation}
                songKey={follower.song?.key ?? ""}
              />
            </Part>
          )}

          {screen === "band" && notes && (
            <Part title="Mis notas">
              <NotesPart {...notes} />
            </Part>
          )}

          {screen === "band" && (
            <Part title="Manejar la música">
              {may ? (
                <p className="text-soft text-pretty">
                  Podés manejarla desde acá, con los mismos botones que en el equipo que dirige. En
                  «Mezcla» están también los volúmenes.
                </p>
              ) : (
                <>
                  <p className="mb-3 text-soft text-pretty">
                    {wishes
                      ? "Ya lo pediste. Te lo tienen que habilitar en el equipo que dirige, tocando el título y «Banda»."
                      : "Para el director o quien está en el sonido: repetir, saltar a otra parte o mover la mezcla desde este equipo. Hace falta que te lo habiliten."}
                  </p>
                  <Button
                    onClick={() => follower.wish(!wishes)}
                    disabled={follower.link !== "in"}
                    className="w-full min-h-12! text-base!"
                  >
                    {wishes ? "Ya no hace falta" : "Pedir para manejar"}
                  </Button>
                </>
              )}
            </Part>
          )}

          {/* En el navegador, por el wifi, no dejan usar el micrófono: ahí no aparece. */}
          {screen === "band" && navigator.mediaDevices && (
            <Part title="Afinador">
              {tuning ? (
                <Tuner notation={notation} />
              ) : (
                <Button
                  icon={Guitar}
                  onClick={() => setTuning(true)}
                  className="w-full min-h-12! text-base!"
                >
                  Afinar mi instrumento
                </Button>
              )}
            </Part>
          )}

          <Part title="Tu nombre">
            <Field
              label="Tu nombre"
              value={myName()}
              placeholder="Para que sepan quién está"
              longest={LONGEST_NAME}
              onDone={(name) => {
                keepName(name);
                follower.rename(name);
              }}
              className="h-13 w-full rounded-xl bg-deep! px-4 text-lg font-medium inset-ring inset-ring-line"
            />
          </Part>

          <Part title="Pantalla">
            <FullScreen />
            <p className="mt-1 text-sm text-soft text-pretty">
              Queda encendida mientras mirás. Si igual se apaga, en los ajustes del equipo alargá el
              tiempo que tarda en bloquearse.
            </p>
          </Part>

          {onLeave && (
            <Button icon={LogOut} onClick={onLeave} className="w-full min-h-12! text-base!">
              Salir de la banda
            </Button>
          )}

          <Part title="Acerca de">
            <p className="mb-3 text-sm text-soft text-pretty">
              {`WorshipFlow es software libre (AGPL-3.0), sin ninguna garantía.${SOURCE ? ` El código de esta versión: ${SOURCE.replace("https://", "")}` : ""}`}
            </p>
            <div className="grid gap-2">
              <LongText title="La licencia (AGPL)" file="/agpl.txt" />
              <LongText title="Las de todas las piezas" file="/licencias.txt" />
            </div>
          </Part>
        </>
      )}
    </Sheet>
  );
}

/** Sin las barras del navegador entra más letra. Un iPhone no lo permite, y ahí no aparece. */
function FullScreen() {
  const whole = useWhole();
  if (!document.fullscreenEnabled) return null;
  return <Switch label="Sin las barras del navegador" on={whole} onChange={fillScreen} />;
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section>
    <h3 className="mb-2.5 text-lg font-semibold">{title}</h3>
    {children}
  </section>
);
