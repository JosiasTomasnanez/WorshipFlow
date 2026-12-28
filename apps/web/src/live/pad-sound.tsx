import { AudioLines } from "lucide-react";
import { useState } from "react";
import { PAD_SOUNDS, type PadSound } from "../audio/pad-sounds";
import { Button } from "../ui/button";
import { Sheet } from "../ui/sheet";
import { TouchButton } from "../ui/touch-button";
import { type PadPlan, soundOf } from "./pad-plan";

const ABOUT: Record<PadSound, [name: string, like: string]> = {
  warm: ["Cálido", "el de siempre"],
  piano: ["Piano", "muy suave, con el pedal"],
  strings: ["Cuerdas", "una orquesta de fondo"],
  choir: ["Voces", "un coro que dice «ah»"],
  organ: ["Órgano", "quieto y parejo"],
  bright: ["Brillante", "agudo, como cristal"],
  deep: ["Profundo", "grave, para parlantes grandes"],
};

interface PadSoundsProps {
  plan: PadPlan;
  onChange: (plan: PadPlan) => void;
}

/** Con qué suena el pad. Si ya está sonando, pasa de uno a otro de a poco: se puede elegir escuchando. */
export function PadSounds({ plan, onChange }: PadSoundsProps) {
  const chosen = soundOf(plan);
  return (
    <fieldset aria-label="Sonido del pad" className="grid grid-cols-2 gap-2">
      {PAD_SOUNDS.map((sound) => {
        const [name, like] = ABOUT[sound];
        return (
          <button
            key={sound}
            type="button"
            aria-pressed={sound === chosen}
            aria-label={`${name}, ${like}`}
            onClick={() => onChange({ ...plan, sound })}
            className="key flex min-h-16 flex-col items-start justify-center rounded-xl px-3.5 py-2 text-left leading-tight transition-[filter,scale] active:scale-[0.98] aria-pressed:key-lit"
          >
            <span className="text-lg font-semibold tracking-tight">{name}</span>
            <span className="mt-0.5 text-sm text-pretty opacity-75">{like}</span>
          </button>
        );
      })}
    </fieldset>
  );
}

interface PadSoundButtonProps extends PadSoundsProps {
  className?: string;
}

/** Al lado de las notas: dice con cuál suena, y deja elegir otro sin dejar de tocar. */
export function PadSoundButton({ plan, onChange, className = "" }: PadSoundButtonProps) {
  const [open, setOpen] = useState(false);
  const [name] = ABOUT[soundOf(plan)];
  return (
    <>
      <TouchButton
        means="sonido"
        aria-label={`Sonido del pad: ${name}`}
        onPress={() => setOpen(true)}
        className={`key flex items-center justify-center gap-2 rounded-xl px-3 text-base leading-tight font-semibold tracking-tight transition-[filter,scale] active:scale-[0.97] active:brightness-125 ${className}`}
      >
        <AudioLines aria-hidden className="size-5 shrink-0" />
        <span className="hidden font-medium text-soft tall:inline desk:inline">Sonido</span>
        {name}
      </TouchButton>
      {open && (
        <Sheet
          title="Sonido del pad"
          detail="Cada canción se acuerda del suyo."
          onClose={() => setOpen(false)}
          letKeys
        >
          {(close) => (
            <div className="space-y-4">
              <PadSounds plan={plan} onChange={onChange} />
              <Button main onClick={close} className="w-full">
                Listo
              </Button>
            </div>
          )}
        </Sheet>
      )}
    </>
  );
}
