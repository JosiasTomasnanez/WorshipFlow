import { Card, Hint } from "../adjust/card";
import { LENGTHS, lengthOf, type Meter, quarters, usualLength } from "../song/score";
import { Labelled } from "../ui/labelled";
import { Segments } from "../ui/segments";
import { TempoField } from "../ui/tempo-field";
import { minutes } from "../ui/time";
import type { Change } from "../ui/use-draft";
import { type Draft, metered, meterOf, paced, stretched, tempoOf } from "./draft";

const METERS: readonly Meter[] = [
  { beatsPerBar: 4, beatUnit: 4 },
  { beatsPerBar: 3, beatUnit: 4 },
  { beatsPerBar: 6, beatUnit: 8 },
];
/** Lo que sabe tocar la banda, en negras por minuto. */
const SLOWEST = 30;
const FASTEST = 300;

interface TempoCardProps {
  draft: Draft;
  change: Change<Draft>;
}

/** A qué velocidad va, y cuánto dura cada renglón: de las dos cosas sale lo que dura la canción. */
export function TempoCard({ draft, change }: TempoCardProps) {
  const { score, timed } = draft;
  const beat = quarters(1, score);
  const { seconds } = lengthOf(score);
  const each = score.each ?? usualLength(score);
  return (
    <Card
      title="Tempo"
      alert={
        timed
          ? undefined
          : "Falta el tempo. Marcalo con el dedo mientras la escuchás, o escribilo si lo sabés."
      }
    >
      <TempoField
        value={tempoOf(score)}
        within={[Math.ceil(SLOWEST / beat), Math.floor(FASTEST / beat)]}
        onChange={(tempo) => change((now) => paced(now, tempo))}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Labelled name="Compás">
          <Segments
            label="Compás"
            options={METERS.map((meter) => ({ value: meterOf(meter), name: meterOf(meter) }))}
            value={meterOf(score)}
            onChange={(value) => {
              const meter = METERS.find((one) => meterOf(one) === value);
              if (meter) change((now) => metered(now, meter));
            }}
          />
        </Labelled>
        <Labelled name="Compases por renglón">
          <Segments
            label="Compases por renglón"
            options={LENGTHS.map((length) => ({ value: `${length}`, name: `${length}` }))}
            value={`${each}`}
            onChange={(value) => change((now) => stretched(now, Number(value)))}
          />
        </Labelled>
      </div>
      {seconds > 0 && (
        <Hint>
          {`Así dura ${minutes(seconds)}. Si la que conocés dura más o menos el doble o la mitad, cambiá los compases por renglón.`}
        </Hint>
      )}
    </Card>
  );
}
