import type { Notation } from "../song/chords";
import { ENDLESS, padded } from "../song/endless";
import type { Moment } from "../song/setlist";
import { Labelled } from "../ui/labelled";
import { NoteGrid } from "../ui/note-grid";
import { Segments } from "../ui/segments";
import { TempoField } from "../ui/tempo-field";

const METERS = ["2/4", "3/4", "4/4", "6/8", "12/8"];

interface MomentFieldsProps {
  value: Moment;
  notation: Notation;
  onChange: (moment: Moment) => void;
}

/** Qué suena en un momento sin canción. */
export function MomentFields({ value, notation, onChange }: MomentFieldsProps) {
  const { what, key, tempo, beatsPerBar, beatUnit } = value;
  return (
    <>
      <Segments
        label="Qué suena"
        options={ENDLESS.map(({ what, name }) => ({ value: what, name }))}
        value={what}
        onChange={(what) => onChange({ ...value, what })}
      />
      {padded({ endless: what }) && (
        <Labelled name="Tono del pad">
          <NoteGrid
            label="Tono del pad"
            value={key}
            notation={notation}
            onChoose={(key) => onChange({ ...value, key })}
          />
        </Labelled>
      )}
      {what !== "pad" && (
        <Labelled name="Tempo del click">
          <TempoField value={tempo} onChange={(tempo) => onChange({ ...value, tempo })} />
          <Segments
            label="Compás"
            options={METERS.map((name) => ({ value: name, name }))}
            value={`${beatsPerBar}/${beatUnit}`}
            onChange={(meter) => {
              const [beatsPerBar = 4, beatUnit = 4] = meter.split("/").map(Number);
              onChange({ ...value, beatsPerBar, beatUnit });
            }}
          />
        </Labelled>
      )}
    </>
  );
}
