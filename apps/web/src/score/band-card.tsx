import { Check } from "lucide-react";
import { Card } from "../adjust/card";
import type { BandTrack } from "../audio/media-host";
import type { Style } from "../song/score";
import { Labelled } from "../ui/labelled";
import type { Change } from "../ui/use-draft";
import { EVERYONE, PLAYERS } from "./compose";
import { type Draft, styled } from "./draft";

const STYLES: readonly { value: Style; name: string; detail: string }[] = [
  { value: "calm", name: "Tranquila", detail: "Empieza casi sin batería y va creciendo" },
  { value: "steady", name: "Con ritmo", detail: "Batería y guitarras parejas" },
  { value: "driving", name: "Rápida", detail: "Con mucho empuje, para saltar" },
  { value: "cumbia", name: "Cumbia", detail: "Con güiro, congas y bajo de cumbia" },
];

interface BandCardProps {
  draft: Draft;
  change: Change<Draft>;
}

/** Cómo toca la banda, y quiénes. */
export function BandCard({ draft, change }: BandCardProps) {
  const { band, style, beatsPerBar, beatUnit } = draft.score;
  // La cumbia va siempre de a cuatro.
  const styles = STYLES.filter(({ value }) => value !== "cumbia" || beatsPerBar / beatUnit === 1);
  const toggle = (who: BandTrack) =>
    change((now) => ({
      ...now,
      score: {
        ...now.score,
        band: EVERYONE.filter((one) => now.score.band.includes(one) !== (one === who)),
      },
    }));
  return (
    <Card title="La banda">
      <fieldset aria-label="Cómo toca" className="grid grid-cols-2 gap-2">
        {styles.map(({ value, name, detail }) => (
          <button
            key={value}
            type="button"
            aria-pressed={value === style}
            onClick={() => change((now) => styled(now, value))}
            className="group key flex min-h-20 flex-col justify-center gap-1 rounded-xl px-3.5 py-2.5 text-left aria-pressed:key-lit"
          >
            <span className="text-lg leading-tight font-semibold tracking-tight">{name}</span>
            <span className="text-[0.8125rem] leading-snug text-soft group-aria-pressed:text-inherit">
              {detail}
            </span>
          </button>
        ))}
      </fieldset>
      <Labelled name="Quiénes tocan">
        <div className="grid grid-cols-2 gap-x-2 gap-y-1">
          {EVERYONE.map((who) => {
            const on = band.includes(who);
            return (
              <button
                key={who}
                type="button"
                role="switch"
                aria-checked={on}
                onClick={() => toggle(who)}
                className={`flex min-h-11 items-center gap-2.5 text-left leading-tight ${on ? "" : "text-soft"}`}
              >
                <span
                  className={`grid size-6 shrink-0 place-items-center rounded-lg inset-ring inset-ring-line ${on ? "bg-bright text-dark" : "bg-raised"}`}
                >
                  {on && <Check aria-hidden className="size-4 stroke-3" />}
                </span>
                {PLAYERS[who].name}
              </button>
            );
          })}
        </div>
      </Labelled>
    </Card>
  );
}
