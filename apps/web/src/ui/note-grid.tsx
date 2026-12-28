import { type Notation, spell } from "../song/chords";
import { isMinor, keysOf, tonic } from "../song/key";

interface NoteGridProps {
  label: string;
  /** El tono elegido, o vacío. */
  value: string;
  /** Si los que se ofrecen son menores. */
  minor?: boolean;
  /** Los que conviene reconocer entre los doce, y cómo se llaman. */
  marks?: readonly { key: string; name: string }[];
  notation: Notation;
  onChoose: (key: string) => void;
}

/** Los doce tonos, para elegir uno. */
export const NoteGrid = ({
  label,
  value,
  minor = false,
  marks = [],
  notation,
  onChoose,
}: NoteGridProps) => (
  <fieldset aria-label={label} className="grid grid-cols-4 gap-2 sm:grid-cols-3 flat:grid-cols-6">
    {keysOf(minor).map((key, note) => {
      const mark = marks.find((one) => tonic(one.key) === note);
      return (
        <button
          key={key}
          type="button"
          aria-pressed={isMinor(value) === minor && tonic(value) === note}
          onClick={() => onChoose(key)}
          className="group key flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-xl leading-none font-semibold tracking-tight aria-pressed:key-lit"
        >
          {spell(key, notation)}
          {mark && (
            <span className="text-[0.6875rem] leading-none font-medium tracking-normal text-soft group-aria-pressed:text-inherit">
              {mark.name}
            </span>
          )}
        </button>
      );
    })}
  </fieldset>
);
