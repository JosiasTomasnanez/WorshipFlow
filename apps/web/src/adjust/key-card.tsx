import { useState } from "react";
import { tonic } from "../audio/pad";
import { NOTES } from "../live/pads";
import { type Notation, spell } from "../song/chords";
import type { Recording } from "../song/recording";
import { Button } from "../ui/button";
import { Segments } from "../ui/segments";
import { Sheet } from "../ui/sheet";
import { Card, Hint, SMALL } from "./card";
import type { Edit } from "./use-recording";

const isMinor = (key: string) => /^[A-G][#b]?m/.test(key);

interface KeyCardProps {
  recording: Recording;
  notation: Notation;
  edit: Edit;
}

/** El tono: con él suena el pad, y se muestra al tocar. */
export function KeyCard({ recording: { key, otherKey }, notation, edit }: KeyCardProps) {
  const [choosing, setChoosing] = useState(false);
  return (
    <Card
      title="Tono"
      alert={key ? undefined : "No se encontró. Elegilo así el pad acompaña a la canción."}
      aside={
        <Button className={SMALL} main={!key} onClick={() => setChoosing(true)}>
          {key ? "Cambiar" : "Elegir"}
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
  const [mode, setMode] = useState<"" | "m">(isMinor(value) ? "m" : "");
  return (
    <Sheet title="Tono de la canción" onClose={onClose}>
      {(close) => (
        <div className="space-y-4">
          <Segments
            label="Mayor o menor"
            options={[
              { value: "", name: "Mayor" },
              { value: "m", name: "Menor" },
            ]}
            value={mode}
            onChange={setMode}
          />
          <div className="grid grid-cols-3 gap-2">
            {NOTES.map((note, index) => (
              <button
                key={note}
                type="button"
                aria-pressed={tonic(value) === index && isMinor(value) === (mode === "m")}
                onClick={() => {
                  onChoose(note + mode);
                  close();
                }}
                className="key min-h-16 rounded-xl text-2xl leading-none font-semibold tracking-tight aria-pressed:key-lit"
              >
                {spell(note + mode, notation)}
              </button>
            ))}
          </div>
        </div>
      )}
    </Sheet>
  );
}
