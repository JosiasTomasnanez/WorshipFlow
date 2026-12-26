import { useState } from "react";
import { type Notation, spell } from "../song/chords";
import { distance, isMinor, raised } from "../song/key";
import {
  AS_RECORDED,
  described,
  FASTEST,
  type Facts,
  factsIn,
  isFar,
  isRecorded,
  type Manner,
  SLOWEST,
  sameManner,
  speedTo,
} from "../song/manner";
import { Button } from "./button";
import { Labelled } from "./labelled";
import { NoteGrid } from "./note-grid";
import { Sheet } from "./sheet";
import { TempoField } from "./tempo-field";

type Heard = Pick<Facts, "key" | "tempo">;

interface MannerSheetProps {
  /** Dónde vale lo que elijan: siempre, o solo en un repertorio. */
  detail: string;
  /** Cómo es la grabación, con el tempo sin redondear. */
  recorded: Heard;
  value: Manner;
  /** Si es solo por una vez, cómo va siempre. */
  usual?: Manner | undefined;
  notation: Notation;
  /** Recién al cerrar: mientras prueban uno y otro, no hace falta preparar nada. */
  onDone: (manner: Manner) => void;
  onClose: () => void;
}

/** En qué tono y a qué tempo se toca una canción. */
export function MannerSheet(props: MannerSheetProps) {
  const { detail, recorded, value, usual, notation, onDone, onClose } = props;
  const [chosen, setChosen] = useState(value);
  const { shift, speed } = chosen;
  const said = (manner: Manner) => {
    const { key, tempo } = factsIn({ ...recorded, seconds: 0 }, manner);
    return [spell(key, notation), tempo].filter(Boolean).join(" · ");
  };
  const home = usual ?? AS_RECORDED;
  const known = recorded.key !== "";
  return (
    <Sheet
      title="Tono y tempo"
      detail={detail}
      onClose={() => {
        if (!sameManner(chosen, value)) onDone(chosen);
        onClose();
      }}
    >
      {(close) => (
        <div className="space-y-5">
          <Labelled name="Tono">
            {known ? (
              <NoteGrid
                label="Tono"
                value={raised(recorded.key, shift)}
                minor={isMinor(recorded.key)}
                marks={[
                  { key: recorded.key, name: "original" },
                  ...(usual && !isRecorded(usual)
                    ? [{ key: raised(recorded.key, usual.shift), name: "siempre" }]
                    : []),
                ]}
                notation={notation}
                onChoose={(key) =>
                  setChosen((now) => ({ ...now, shift: distance(recorded.key, key) }))
                }
              />
            ) : (
              <p className="text-lg leading-snug">
                Falta saber en qué tono está la grabación. Se elige en «Ajustar».
              </p>
            )}
          </Labelled>
          <Labelled name="Tempo">
            <TempoField
              value={Math.round(recorded.tempo * speed)}
              within={[Math.ceil(recorded.tempo * SLOWEST), Math.floor(recorded.tempo * FASTEST)]}
              onChange={(tempo) =>
                setChosen((now) => ({ ...now, speed: speedTo(recorded.tempo, tempo) }))
              }
            />
          </Labelled>
          {/* Siempre el mismo alto: si no, al elegir se correría lo de arriba. */}
          <div className="min-h-19 space-y-1 leading-snug text-pretty">
            <p>{`${described(chosen, true)}.`}</p>
            {isFar(chosen) && (
              <p data-tone="careful" className="text-[0.9375rem] text-bright">
                Tan lejos puede sonar raro. Escuchala antes.
              </p>
            )}
          </div>
          <div className="grid gap-2">
            <Button main onClick={close}>
              Listo
            </Button>
            <Button disabled={sameManner(chosen, home)} onClick={() => setChosen(home)}>
              {`${usual ? "Como siempre" : "Como se grabó"}: ${said(home)}`}
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
