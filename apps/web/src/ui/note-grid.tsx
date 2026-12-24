import { tonic } from "../audio/pad";
import { type Notation, spell } from "../song/chords";

/** Como se los nombra en la iglesia, desde Do. */
export const NOTES = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

interface NoteGridProps {
  label: string;
  /** El tono elegido, o vacío. */
  value: string;
  /** Lo que se le suma a cada nota: `m` si son tonos menores. */
  mode?: string;
  notation: Notation;
  onChoose: (key: string) => void;
}

/** Los doce tonos, para elegir uno. */
export const NoteGrid = ({ label, value, mode = "", notation, onChoose }: NoteGridProps) => (
  <fieldset aria-label={label} className="grid grid-cols-4 gap-2 sm:grid-cols-3 flat:grid-cols-6">
    {NOTES.map((note, index) => (
      <button
        key={note}
        type="button"
        aria-pressed={tonic(value) === index}
        onClick={() => onChoose(note + mode)}
        className="key min-h-14 rounded-xl text-xl leading-none font-semibold tracking-tight aria-pressed:key-lit"
      >
        {spell(note + mode, notation)}
      </button>
    ))}
  </fieldset>
);
