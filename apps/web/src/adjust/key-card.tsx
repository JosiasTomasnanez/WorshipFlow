import { useState } from "react";
import { type Notation, spell } from "../song/chords";
import { isMinor } from "../song/key";
import type { Recording } from "../song/recording";
import { Button } from "../ui/button";
import { NoteGrid } from "../ui/note-grid";
import { Segments } from "../ui/segments";
import { Sheet } from "../ui/sheet";
import { Card, Hint, SMALL } from "./card";
import type { Edit } from "./use-recording";

interface KeyCardProps {
  recording: Recording;
  notation: Notation;
  edit: Edit;
}

/** El tono en que se grabó. De él salen los acordes y el pad, y en cuál queda si la llevan a otro. */
export function KeyCard({ recording, notation, edit }: KeyCardProps) {
  const { key, otherKey, score } = recording;
  const [choosing, setChoosing] = useState(false);
  return (
    <Card
      title={score ? "Tono" : "Tono de la grabación"}
      alert={key ? undefined : "No se encontró. Elegilo así el pad acompaña a la canción."}
      aside={
        <Button className={SMALL} main={!key} onClick={() => setChoosing(true)}>
          {key ? "Corregir" : "Elegir"}
        </Button>
      }
    >
      {key && (
        <p className="font-mono text-4xl leading-none font-semibold tracking-tighter">
          {spell(key, notation)}
          <span className="ml-3 font-sans text-base font-normal tracking-normal text-soft">
            {isMinor(key) ? "menor" : "mayor"}
          </span>
        </p>
      )}
      {otherKey && (
        <div className="flex flex-wrap items-center gap-3">
          <Hint>De oído se parece mucho a otro. Si no es ese, es este:</Hint>
          <Button
            className={SMALL}
            onClick={() => edit((now) => ({ ...now, key: otherKey, otherKey: now.key }))}
          >
            {spell(otherKey, notation)}
          </Button>
        </div>
      )}
      {choosing && (
        <KeySheet
          value={key}
          notation={notation}
          onChoose={(key) => edit((now) => ({ ...now, key, otherKey: null }))}
          onClose={() => setChoosing(false)}
        />
      )}
    </Card>
  );
}

interface KeySheetProps {
  value: string;
  notation: Notation;
  onChoose: (key: string) => void;
  onClose: () => void;
}

function KeySheet({ value, notation, onChoose, onClose }: KeySheetProps) {
  const [minor, setMinor] = useState(isMinor(value));
  return (
    <Sheet title="Tono de la canción" onClose={onClose}>
      {(close) => (
        <div className="space-y-4">
          <Segments
            label="Mayor o menor"
            options={[
              { value: "major", name: "Mayor" },
              { value: "minor", name: "Menor" },
            ]}
            value={minor ? "minor" : "major"}
            onChange={(mode) => setMinor(mode === "minor")}
          />
          <NoteGrid
            label="Tono"
            value={value}
            minor={minor}
            notation={notation}
            onChoose={(key) => {
              onChoose(key);
              close();
            }}
          />
        </div>
      )}
    </Sheet>
  );
}
