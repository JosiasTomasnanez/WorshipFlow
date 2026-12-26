import { Scissors } from "lucide-react";
import type { Recording } from "../song/recording";
import { newsOf } from "../split/split-news";
import { useSplitting } from "../split/splitter";
import { Card, Hint } from "./card";

interface SplitCardProps {
  recording: Recording;
  /** El repertorio desde el que se vino. */
  from: string;
}

/** Vino entera, en un solo archivo. */
export function SplitCard({ recording: { id }, from }: SplitCardProps) {
  const state = useSplitting(id);
  const going = state?.step === "waiting" || state?.step === "working";
  return (
    <Card title={going ? "Se está separando" : "Está entera"}>
      <Hint>
        {going
          ? "Sigue sola mientras hacés otra cosa. Cuando termine, acá aparecen las cuatro pistas."
          : "Vino en un solo archivo. La app la puede separar en voz, batería, bajo y lo demás, para que callen lo que tocan ustedes."}
      </Hint>
      <a
        href={`#separar/${id}${from && `/${from}`}`}
        className="key flex min-h-14 items-center justify-center gap-3 rounded-2xl px-5 py-3 text-lg leading-tight font-semibold tracking-tight transition active:scale-[0.98]"
      >
        <Scissors aria-hidden className="size-6 shrink-0" />
        {going ? newsOf(state) : "Separar los instrumentos"}
      </a>
    </Card>
  );
}
