import { useState } from "react";
import type { Notation } from "../song/chords";
import { ENDLESS } from "../song/endless";
import type { Moment } from "../song/setlist";
import { Button } from "../ui/button";
import { Sheet } from "../ui/sheet";
import { MomentFields } from "./moment-fields";
import { TextBox } from "./text-box";

interface MomentSheetProps {
  /** El tono de la canción de antes: casi siempre el pad sigue en ese. */
  startKey: string;
  notation: Notation;
  onAdd: (title: string, moment: Moment) => void;
  onClose: () => void;
}

/** Agrega un momento que no es una canción cargada. */
export function MomentSheet({ startKey, notation, onAdd, onClose }: MomentSheetProps) {
  const [title, setTitle] = useState("");
  const [moment, setMoment] = useState<Moment>({
    what: "pad",
    key: startKey || "C",
    tempo: 72,
    beatsPerBar: 4,
    beatUnit: 4,
  });
  const usual = ENDLESS.find(({ what }) => what === moment.what)?.name ?? "";
  return (
    <Sheet
      title="Pad o click"
      detail="Para una oración, o para una canción que tocan sin pistas. Suena hasta que pasen a lo que sigue."
      onClose={onClose}
    >
      {(close) => (
        <form
          className="space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            onAdd(title.trim() || usual, moment);
            close();
          }}
        >
          <MomentFields value={moment} notation={notation} onChange={setMoment} />
          <TextBox
            label="Cómo se llama"
            value={title}
            placeholder="Por ejemplo, Oración"
            longest={60}
            onChange={setTitle}
          />
          <Button type="submit" main className="w-full">
            Agregar
          </Button>
        </form>
      )}
    </Sheet>
  );
}
