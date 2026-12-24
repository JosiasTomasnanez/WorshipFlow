import { type Notation, spell } from "../song/chords";
import { Segments } from "./segments";

interface NotationChoiceProps {
  value: Notation;
  onChange: (notation: Notation) => void;
}

/** C D E, o Do Re Mi. */
export const NotationChoice = ({ value, onChange }: NotationChoiceProps) => (
  <Segments
    label="Cómo se escriben los acordes"
    options={(["letters", "latin"] as const).map((value) => ({
      value,
      name: ["C", "D", "E"].map((chord) => spell(chord, value)).join("  "),
    }))}
    value={value}
    onChange={onChange}
  />
);
