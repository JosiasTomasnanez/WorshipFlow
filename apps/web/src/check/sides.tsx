import { Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { openAudio } from "../audio/context";
import { pluck } from "../audio/pluck";
import { single } from "../live/spread";
import { Button } from "../ui/button";
import { PANEL } from "../ui/page";

const SIDES = [
  { side: 0, name: "Izquierda", look: "-scale-x-100" },
  { side: 1, name: "Derecha", look: "order-last" },
] as const;

/** Suena de un lado o del otro, para mirar los cables y los canales de la consola. */
export function Sides({ first }: { first: boolean }) {
  const context = useRef<AudioContext | null>(null);
  const hush = useRef<(() => void) | null>(null);
  const [sounding, setSounding] = useState<0 | 1 | null>(null);
  const [most, setMost] = useState(2);
  useEffect(() => () => void context.current?.close(), []);

  return (
    // Si hay algo para resolver, eso va antes. Cambia solo de lugar, así lo que suena no se corta.
    <section data-tone="base" className={`${PANEL} ${first ? "-order-1" : ""}`}>
      <h2 className="text-lg font-semibold">¿Sale bien por cada lado?</h2>
      <p className="mt-0.5 max-w-prose text-soft">
        Tocá uno y fijate en qué canal de la consola aparece. Si salen al revés, cambiá los cables
        de lugar.
      </p>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:max-w-md">
        {SIDES.map(({ side, name, look }) => (
          <Button
            key={name}
            main={sounding === side}
            onClick={() => {
              context.current ??= openAudio(48_000);
              setMost(context.current.destination.maxChannelCount);
              hush.current?.();
              hush.current = pluck(context.current, single(side), () =>
                setSounding((now) => (now === side ? null : now)),
              );
              setSounding(side);
            }}
          >
            <Volume2 aria-hidden className={`size-6 shrink-0 ${look}`} />
            {name}
          </Button>
        ))}
      </div>
      {most > 2 && (
        <p className="mt-4 text-soft text-pretty">
          {`Este equipo tiene ${most} salidas. `}
          <a href="#salidas" className="font-semibold text-ink underline underline-offset-4">
            Darle a cada instrumento su canal
          </a>
        </p>
      )}
    </section>
  );
}
