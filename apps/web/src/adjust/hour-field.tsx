import { Lightbulb } from "lucide-react";
import { outputs } from "../audio/outputs";
import { codeChannel, hourText } from "../live/timecode";
import type { Recording } from "../song/recording";
import type { Edit } from "./use-recording";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

interface HourFieldProps {
  recording: Recording;
  edit: Edit;
}

/** A qué hora empieza en el código de tiempo. Solo si en este equipo se usa: a los demás no les dice nada. */
export function HourField({ recording: { hour }, edit }: HourFieldProps) {
  // Si las luces ya la tienen a una hora fija, se tiene que ver aunque hoy no esté la consola.
  if (hour === undefined && codeChannel(outputs()) === null) return null;
  return (
    <div className="flex max-w-full items-center gap-2.5 text-soft">
      <Lightbulb aria-hidden className="size-4.5 shrink-0" />
      <select
        aria-label="A qué hora empieza para las luces"
        value={hour ?? ""}
        onChange={({ target: { value } }) =>
          edit((now) => ({ ...now, hour: value === "" ? undefined : Number(value) }))
        }
        className="h-11 min-w-0 rounded-lg bg-transparent pr-8 font-semibold hover:text-ink"
      >
        <option value="">Luces: según el repertorio</option>
        {HOURS.map((one) => (
          <option key={one} value={one}>{`Luces: ${hourText(one)}`}</option>
        ))}
      </select>
    </div>
  );
}
