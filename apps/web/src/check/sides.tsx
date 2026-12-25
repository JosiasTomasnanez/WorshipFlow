import { Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { openAudio } from "../audio/context";
import { Button } from "../ui/button";
import { PANEL } from "../ui/page";

/** Un acorde de a una nota, fácil de reconocer entre otros ruidos. */
const NOTES = [293.66, 369.99, 440, 587.33];
/** Lo que hay entre una y otra, y lo que tarda en apagarse la última, en segundos. */
const STEP = 0.22;
const FADE = 0.9;

/** La toca por un solo lado, y avisa cuando termina. */
function pluck(context: AudioContext, side: 0 | 1, onEnd: () => void): () => void {
  const sides = new ChannelMergerNode(context, { numberOfInputs: 2 });
  sides.connect(context.destination);
  const start = context.currentTime + 0.05;
  NOTES.forEach((frequency, index) => {
    const at = start + index * STEP;
    const note = new OscillatorNode(context, { type: "triangle", frequency });
    const volume = new GainNode(context, { gain: 0 });
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.5, at + 0.008);
    volume.gain.exponentialRampToValueAtTime(0.001, at + FADE);
    note.connect(volume).connect(sides, 0, side);
    note.start(at);
    note.stop(at + FADE);
    if (index === NOTES.length - 1) note.onended = onEnd;
  });
  return () => sides.disconnect();
}

const SIDES = [
  { side: 0, name: "Izquierda", look: "-scale-x-100" },
  { side: 1, name: "Derecha", look: "order-last" },
] as const;

/** Suena de un lado o del otro, para mirar los cables y los canales de la consola. */
export function Sides({ first }: { first: boolean }) {
  const context = useRef<AudioContext | null>(null);
  const hush = useRef<(() => void) | null>(null);
  const [sounding, setSounding] = useState<0 | 1 | null>(null);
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
              hush.current?.();
              hush.current = pluck(context.current, side, () =>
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
    </section>
  );
}
