import { type ReactNode, useState } from "react";
import { type Notation, spell } from "../song/chords";
import { lasting, type Section, type Song } from "../song/demo";
import { tonic } from "../song/key";
import { described, type Manner } from "../song/manner";
import type { Notes } from "../song/notes";
import type { Reading } from "../song/reading";
import { Button } from "../ui/button";
import { ReadingChoice } from "../ui/reading-choice";
import { Sheet } from "../ui/sheet";
import { Switch } from "../ui/switch";
import { minutes } from "../ui/time";
import type { Click } from "./click";
import { ClickSettings } from "./click-settings";
import { LIST_HELP, LIVE_HELP } from "./help";
import { HelpList } from "./help-list";
import { listedKeys, SONG_KEYS } from "./keys";
import type { Mix } from "./mix";
import { MIX_HELP } from "./mix-help";
import { NotesPart } from "./notes-part";
import type { PadPlan } from "./pad-plan";
import { PadSounds } from "./pad-sound";
import { sceneWords } from "./scene-panel";
import { SongVolume } from "./song-volume";
import { VoiceSettings } from "./voice-settings";

const VIEW_KEYS = [
  { label: "+ −", does: "El click, más fuerte o más bajo" },
  { label: "M", does: "Ver la mezcla" },
  { label: "P", does: "Ver los pads" },
];

interface SongSheetProps {
  song: Song;
  /** La parte en la que están. */
  section: Section;
  /** Si es un momento sin canción, qué suena. No hay nada que ordenar ni que corregir. */
  moment?: string | undefined;
  /** Para pasar a la lista o a la banda. */
  tabs?: ReactNode;
  /** Es de un repertorio. */
  listed: boolean;
  /** Si no va como siempre, en qué orden. Si no, si es distinto al de la grabación. */
  order: string | boolean;
  /** No suena nada. Cambiar algo es abrir la canción de nuevo, y con la música andando no se puede. */
  quiet: boolean;
  /** Cambiar las partes y el orden. */
  onArrange: () => void;
  /** Elegir otro de los que tiene, o armarlo. */
  onOrder: () => void;
  /** En qué tono y a qué tempo va, y cómo elegir otro. */
  manner?: Manner | undefined;
  onManner?: (() => void) | undefined;
  /** Corregir una canción cargada por ustedes. */
  onAdjust?: (() => void) | undefined;
  click: Click;
  onClickChange: (click: Click) => void;
  /** Hace oír el click, si no suena nada. */
  onClickHear: () => void;
  mix: Mix;
  onMix: (mix: Mix) => void;
  /** La app no pudo traer su voz para anunciar las partes. */
  voiceless: boolean;
  padPlan: PadPlan;
  onPadPlan: (plan: PadPlan) => void;
  /** Ya está cargada: al elegir cómo suena el click, se lo oye. */
  loaded: boolean;
  notation: Notation;
  onNotation: (notation: Notation) => void;
  reading: Reading;
  onReading: (reading: Reading) => void;
  notes: Notes;
  onNotes: (notes: Notes) => void;
  /** Deja los volúmenes como vienen de fábrica. */
  onReset: () => void;
  onClose: () => void;
}

/** Los datos de la canción y cómo se maneja todo. No hace falta para tocar. */
export function SongSheet(props: SongSheetProps) {
  const {
    song,
    section,
    moment,
    tabs,
    listed,
    order,
    quiet,
    onArrange,
    onOrder,
    manner,
    onManner,
  } = props;
  const { onAdjust, click, onClickChange, onClickHear, mix, onMix, voiceless } = props;
  const { padPlan, onPadPlan, loaded, notation, onNotation, onReset, onClose } = props;
  const { reading, onReading, notes, onNotes } = props;
  const [reset, setReset] = useState(false);
  const lost = tonic(song.key) === null;
  const how = typeof order === "string" ? order : order ? "Armado por ustedes" : "Como se grabó";
  return (
    // El pedal sigue andando: mirar la ayuda no puede dejar a nadie sin manejar la canción.
    <Sheet title={song.title} detail={moment ?? song.credits} onClose={onClose} letKeys>
      {(close) => (
        <>
          {tabs}
          {!moment && (
            <Part title="Orden y partes">
              <p className="mb-3 text-soft">
                {`${how}: ${song.sections.length} partes, ${minutes(lasting(song))}.`}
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
              {quiet && (
                <Button onClick={onOrder} className="mt-2 w-full min-h-12! text-base!">
                  Tocarla en otro orden
                </Button>
              )}
            </Part>
          )}

          {song.sections.some((one) => one.scene) && (
            <Part title="Lo que cambia solo">
              <Switch
                label="Cambios por parte"
                detail={`En ${section.name}: ${sceneWords(song, section.scene) || "nada"}`}
                on={mix.scenes}
                onChange={(scenes) => onMix({ ...mix, scenes })}
              />
            </Part>
          )}

          {manner && onManner && (
            <Part title="Tono y tempo">
              <p className="mb-3 text-soft">
                {`${song.key && `En ${spell(song.key, notation)}, `}a ${Math.round(song.tempo)}: ${described(manner)}.`}
              </p>
              <Button disabled={!quiet} onClick={onManner} className="w-full min-h-12! text-base!">
                {quiet ? "Cambiar el tono o el tempo" : "Se cambia con la música en pausa"}
              </Button>
            </Part>
          )}

          <Part title="Click">
            <ClickSettings
              song={song}
              click={click}
              onChange={onClickChange}
              onHear={onClickHear}
              loaded={loaded}
            />
          </Part>

          {!moment && (
            <Part title="Voz guía">
              <VoiceSettings
                song={song}
                mix={mix}
                onMix={onMix}
                click={click}
                onClick={onClickChange}
                missing={voiceless}
              />
            </Part>
          )}

          {!moment && (
            <Part title="Pad en esta canción">
              <Switch
                label="Acompaña toda la canción"
                on={padPlan.along && !lost}
                disabled={lost}
                onChange={(along) => onPadPlan({ ...padPlan, along })}
              />
              <Switch
                label="Queda sonando al terminar"
                on={padPlan.after && !lost}
                disabled={lost}
                onChange={(after) => onPadPlan({ ...padPlan, after })}
              />
              <p className="mt-1 text-sm text-soft text-pretty">
                {lost
                  ? "Hace falta saber el tono de la canción. Se elige en «Corregir la canción»."
                  : "Entra y se va solo, en el tono de la canción. Si lo apagás a mano, queda apagado."}
              </p>
              <h4 className="mt-4 mb-2 font-semibold">Con qué suena</h4>
              <PadSounds plan={padPlan} onChange={onPadPlan} />
            </Part>
          )}

          {onAdjust && (
            <Part title="Click, letra y pistas">
              <Button disabled={!quiet} onClick={onAdjust} className="w-full min-h-12! text-base!">
                {quiet ? "Corregir la canción" : "Se corrige con la música en pausa"}
              </Button>
            </Part>
          )}

          <Part title="Letra y acordes">
            <ReadingChoice
              reading={reading}
              onReading={onReading}
              notation={notation}
              onNotation={onNotation}
              songKey={song.key}
            />
          </Part>

          <Part title="Mis notas">
            <NotesPart song={song} notes={notes} onNotes={onNotes} />
          </Part>

          <Part title="Mezcla">
            {!moment && <SongVolume id={song.id} mix={mix} onMix={onMix} />}
            <Button
              disabled={reset}
              onClick={() => {
                onReset();
                setReset(true);
              }}
              className="mt-4 w-full min-h-12! text-base!"
            >
              {reset ? "Listo: volumen original" : "Volver a los volúmenes originales"}
            </Button>
            <p role="status" className="mt-2 text-sm text-soft">
              No cambia por qué lado sale cada cosa.
            </p>
          </Part>

          <Part title="Qué hace cada cosa">
            <p className="mb-3 text-sm text-soft">A la derecha, cómo se llama en Secuencias.</p>
            <HelpList entries={listed ? [...LIST_HELP, ...LIVE_HELP] : LIVE_HELP} />
          </Part>

          <Part title="En la mezcla">
            <HelpList entries={MIX_HELP} />
          </Part>

          <Part title="Con teclado o pedal">
            <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5">
              {[...listedKeys(), ...(listed ? SONG_KEYS : []), ...VIEW_KEYS].map(
                ({ label, does }) => (
                  <div key={label} className="contents">
                    <dt className="justify-self-start rounded-md bg-raised px-2 py-1 font-mono text-sm inset-ring inset-ring-line">
                      {label}
                    </dt>
                    <dd className="text-soft">{does}</dd>
                  </div>
                ),
              )}
            </dl>
            <p className="mt-3 text-sm text-soft text-pretty">
              Los pedales de pasar páginas andan en el modo «Page Up / Page Down» o en el de
              flechas. Qué hace cada uno se cambia desde el inicio, en «Pedales y teclas», donde
              también se suma un teclado MIDI.
            </p>
          </Part>

          {/* Quien solo recibe la maqueta no tiene la pantalla «Acerca de». */}
          <p className="text-sm text-soft text-pretty">
            WorshipFlow es software libre (AGPL-3.0), sin ninguna garantía.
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
