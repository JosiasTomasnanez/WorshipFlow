import { type Notation, spell } from "../song/chords";
import { firstDegree, type Reading, type Show } from "../song/reading";
import { Segments } from "./segments";

interface ReadingChoiceProps {
  reading: Reading;
  onReading: (reading: Reading) => void;
  notation: Notation;
  onNotation: (notation: Notation) => void;
  /** El tono de la canción, si se sabe. */
  songKey: string;
}

/** Letra, acordes o los dos, y cómo se escriben los acordes. */
export function ReadingChoice(props: ReadingChoiceProps) {
  const { reading, onReading, notation, onNotation, songKey } = props;
  const first = firstDegree(songKey);
  return (
    <div className="flex flex-col gap-2.5">
      <Segments<Show>
        label="Letra o acordes"
        options={[
          { value: "both", name: "Los dos" },
          { value: "lyrics", name: "Solo letra" },
          { value: "chords", name: "Solo acordes" },
        ]}
        value={reading.show}
        onChange={(show) => onReading({ ...reading, show })}
      />
      <Segments<Notation | "numbers">
        label="Cómo se escriben los acordes"
        options={[
          ...(["letters", "latin"] as const).map((value) => ({
            value,
            name: ["C", "D", "E"].map((chord) => spell(chord, value)).join("  "),
          })),
          { value: "numbers", name: "1  4  5", said: "Con números: 1 4 5" },
        ]}
        value={reading.numbers ? "numbers" : notation}
        onChange={(value) => {
          onReading({ ...reading, numbers: value === "numbers" });
          if (value !== "numbers") onNotation(value);
        }}
      />
      {reading.numbers && (
        <p className="text-sm text-soft text-pretty">
          {first === null
            ? "De esta canción no se sabe el tono: los acordes van con su nombre."
            : `En esta canción el 1 es ${spell(first, notation)}. Si le cambian el tono, los números quedan igual.`}
        </p>
      )}
    </div>
  );
}
