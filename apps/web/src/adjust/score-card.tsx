import { Guitar } from "lucide-react";
import { type Recording, spanOf, startOf } from "../song/recording";
import { toneOf } from "../song/tone";
import { bars, minutes } from "../ui/time";
import { Card, Hint } from "./card";
import { Hear } from "./hear";
import type { Listen } from "./use-listen";

interface ScoreCardProps {
  recording: Recording;
  listen: Listen;
  /** El repertorio desde el que se vino. */
  from: string;
}

/** Una canción que tocó la banda de la app: la letra, los acordes y el tempo se cambian donde se la armó. */
export function ScoreCard({ recording, listen, from }: ScoreCardProps) {
  const { id, parts } = recording;
  const lasts = startOf(recording, recording.bars) - startOf(recording, 0);
  return (
    <Card title="Partes" aside={<span className="text-soft">{`Dura ${minutes(lasts)}`}</span>}>
      <Hint>
        La toca la banda de la app. Escuchala, y si algo no va, cambialo y volvé a armarla.
      </Hint>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
        {parts.map((part, index) => {
          const { name, bar } = part;
          const [from, to] = spanOf(recording, index);
          const button = `parte ${index}`;
          return (
            <li key={bar} className="flex gap-2">
              <Hear
                name={button}
                label={`Escuchar ${name}`}
                listen={listen}
                onPlay={() => listen.from(startOf(recording, bar), button)}
              />
              <span
                data-tone={toneOf(part)}
                className="clip flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-xl px-3.5"
              >
                <span className="py-1 leading-tight font-semibold wrap-anywhere">{name}</span>
                <span className="shrink-0 text-sm opacity-75">{bars(to - from)}</span>
              </span>
            </li>
          );
        })}
      </ul>
      <a
        href={`#armar/${id}${from && `/${from}`}`}
        className="key flex min-h-14 items-center justify-center gap-3 rounded-2xl px-5 py-3 text-lg leading-tight font-semibold tracking-tight transition active:scale-[0.98]"
      >
        <Guitar aria-hidden className="size-6 shrink-0" />
        Cambiar acordes, letra o banda
      </a>
    </Card>
  );
}
