import { Lightbulb } from "lucide-react";
import { type ReactNode, useState } from "react";
import { PACES, type Pace } from "../audio/protocol";
import { PANEL } from "../ui/page";
import { Segments } from "../ui/segments";
import { Switch } from "../ui/switch";
import { type CodeSettings, codeChannels, hourText, saveCode, savedCode } from "./timecode";

/** Como se los nombra en una consola de luces. */
const PACE_NAMES: Record<Pace, string> = { 24: "24", 25: "25", 29.97: "29,97 drop", 30: "30" };

interface TimecodePanelProps {
  outputs: number;
  /** Cambió el canal que ocupa: lo demás se reparte de nuevo. */
  onSaved: () => void;
}

/** Por qué canal de la consola sale el código de tiempo, y cómo. */
export function TimecodePanel({ outputs, onSaved }: TimecodePanelProps) {
  const [code, setCode] = useState(() => savedCode(outputs));
  const [full, setFull] = useState(false);
  const change = (news: Partial<CodeSettings>) => {
    const next = { ...code, ...news };
    setCode(next);
    setFull(!saveCode(next));
    onSaved();
  };
  const { on, channel, pace, loud } = code;
  return (
    <section aria-label="Código de tiempo" className={`${PANEL} space-y-4`}>
      <div className="flex items-start gap-3.5">
        <Lightbulb aria-hidden className="mt-3 size-7 shrink-0" />
        <div className="min-w-0 flex-1">
          <Switch
            label="Código de tiempo para las luces"
            detail="Le dice a la consola de luces por qué segundo va la canción, para las que se programan de antes. Es el que se llama SMPTE o LTC."
            on={on}
            onChange={(on) => change({ on })}
          />
        </div>
      </div>
      {full && (
        <p role="alert" className="text-soft">
          No se pudo guardar: este equipo no tiene lugar.
        </p>
      )}
      {on && (
        <>
          <div className="grid gap-4 border-line border-t pt-5 sm:grid-cols-2">
            <Choice
              label="Por qué canal sale"
              value={channel}
              onChange={(value) => change({ channel: Number(value) })}
            >
              {codeChannels(outputs).map((one) => (
                <option key={one} value={one}>{`Canal ${one + 1}`}</option>
              ))}
            </Choice>
            <Choice
              label="Cuadros por segundo"
              value={pace}
              onChange={(value) => change({ pace: PACES.find((one) => one === value) ?? pace })}
            >
              {PACES.map((one) => (
                <option key={one} value={one}>
                  {PACE_NAMES[one]}
                </option>
              ))}
            </Choice>
            <div className="sm:col-span-2">
              <p className="mb-1.5 text-sm font-semibold text-soft">Qué tan fuerte</p>
              <Segments
                label="Qué tan fuerte"
                options={[
                  { value: "low", name: "Bajo" },
                  { value: "middle", name: "Medio" },
                  { value: "high", name: "Alto" },
                ]}
                value={loud}
                onChange={(loud) => change({ loud })}
              />
            </div>
          </div>
          <ul className="list-disc space-y-1.5 pl-5 text-[0.9375rem] text-soft text-pretty">
            <li>
              Suena como un zumbido fuerte. Llevá ese canal solo a la consola de luces, nunca a los
              parlantes. Los instrumentos no salen por ahí.
            </li>
            <li>Los cuadros por segundo tienen que ser los mismos allá.</li>
            <li>
              {`La primera canción del repertorio empieza en ${hourText(1)}, la segunda en ${hourText(2)}, y así. En «Ajustar» se le puede poner a cada una su hora, siempre la misma.`}
            </li>
            <li>Si saltan a otra parte, el código salta con la canción. Al ensayar no sale.</li>
          </ul>
        </>
      )}
    </section>
  );
}

interface ChoiceProps {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  children: ReactNode;
}

const Choice = ({ label, value, onChange, children }: ChoiceProps) => (
  <label className="block min-w-0">
    <span className="mb-1.5 block text-sm font-semibold text-soft">{label}</span>
    <select
      value={value}
      onChange={({ target }) => onChange(target.value)}
      className="h-12 w-full min-w-0 rounded-xl bg-ground pr-8 pl-3 text-base inset-ring inset-ring-line"
    >
      {children}
    </select>
  </label>
);
