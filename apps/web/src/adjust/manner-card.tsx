import { useState } from "react";
import { glance } from "../home/glance";
import { type Notation, spell } from "../song/chords";
import { described, isRecorded } from "../song/manner";
import type { Recording } from "../song/recording";
import { type Making, useMaking, workshop } from "../song/workshop";
import { Button } from "../ui/button";
import { makingText } from "../ui/making";
import { MannerSheet } from "../ui/manner-sheet";
import { Card, Hint, SMALL } from "./card";
import type { Edit } from "./use-recording";

interface MannerCardProps {
  recording: Recording;
  notation: Notation;
  edit: Edit;
}

/** En qué tono y a qué tempo la tocan. No es corregir lo que se reconoció: la grabación queda como está. */
export function MannerCard({ recording, notation, edit }: MannerCardProps) {
  const [choosing, setChoosing] = useState(false);
  const { key, tempo, recorded, manner } = glance(recording);
  const making = useMaking(recording.id, manner);
  const usual = isRecorded(manner);
  return (
    <Card
      title="Cómo la tocan"
      aside={
        <Button className={SMALL} aria-haspopup="dialog" onClick={() => setChoosing(true)}>
          Cambiar
        </Button>
      }
    >
      <p className="font-mono text-4xl leading-none font-semibold tracking-tighter">
        {[spell(key, notation), tempo].filter(Boolean).join(" · ")}
      </p>
      <Hint>
        {usual
          ? "Como se grabó. Se puede llevar a otro tono, o hacer más lenta o más rápida."
          : `${described(manner, true)}. La grabación queda como está.`}
      </Hint>
      {!usual && making && <Progress making={making} />}
      {choosing && (
        <MannerSheet
          detail="Queda así cada vez que la toquen. En un repertorio se puede elegir otro."
          recorded={recorded}
          value={manner}
          notation={notation}
          onDone={(manner) =>
            edit((now) => ({ ...now, manner: isRecorded(manner) ? undefined : manner }))
          }
          onClose={() => setChoosing(false)}
        />
      )}
    </Card>
  );
}

/** Cómo va la preparación. Mientras tanto se puede hacer cualquier otra cosa. */
function Progress({ making }: { making: Making }) {
  if (making.step === "failed") {
    return (
      <div data-tone="careful" className="space-y-3">
        <p role="alert" className="text-[0.9375rem] leading-snug text-bright">
          {making.problem}
        </p>
        <Button className={SMALL} onClick={workshop.refresh}>
          Probar de nuevo
        </Button>
      </div>
    );
  }
  const done = making.step === "making" ? making.done : making.step === "ready" ? 1 : 0;
  return (
    <div data-tone="yes" className="space-y-2">
      <span className="block h-1.5 overflow-hidden rounded-full bg-raised">
        <span
          className="block h-full w-full origin-left bg-bright transition-transform"
          style={{ transform: `scaleX(${done})` }}
        />
      </span>
      <p className="text-[0.9375rem] leading-snug text-soft">
        {makingText(making) ?? "Ya está lista para tocar así."}
      </p>
    </div>
  );
}
