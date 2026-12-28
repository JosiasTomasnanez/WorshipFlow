import { useState } from "react";
import { Card, Hint, SMALL } from "../adjust/card";
import { type Notation, spell } from "../song/chords";
import { isMinor, usualName } from "../song/key";
import { keyIn, transposed } from "../song/score";
import { Button } from "../ui/button";
import { NoteGrid } from "../ui/note-grid";
import { Sheet } from "../ui/sheet";
import type { Change } from "../ui/use-draft";
import type { Draft } from "./draft";

interface ToneCardProps {
  draft: Draft;
  change: Change<Draft>;
  notation: Notation;
}

/** El tono sale de los acordes. Al cambiarlo, cambian todos. */
export function ToneCard({ draft: { score }, change, notation }: ToneCardProps) {
  const [choosing, setChoosing] = useState(false);
  const key = usualName(keyIn(score));
  return (
    <Card
      title="Tono"
      aside={
        key && (
          <Button className={SMALL} aria-haspopup="dialog" onClick={() => setChoosing(true)}>
            Cambiar
          </Button>
        )
      }
    >
      {key ? (
        <p className="font-mono text-4xl leading-none font-semibold tracking-tighter">
          {spell(key, notation)}
          <span className="ml-3 font-sans text-base font-normal tracking-normal text-soft">
            {isMinor(key) ? "menor" : "mayor"}
          </span>
        </p>
      ) : (
        <Hint>Sale solo de los acordes.</Hint>
      )}
      {choosing && (
        <Sheet
          title="Tono"
          detail="Cambian todos los acordes de la canción."
          onClose={() => setChoosing(false)}
        >
          {(close) => (
            <NoteGrid
              label="Tono"
              value={key}
              minor={isMinor(key)}
              notation={notation}
              onChoose={(key) => {
                change((now) => ({ ...now, score: transposed(now.score, key) }));
                close();
              }}
            />
          )}
        </Sheet>
      )}
    </Card>
  );
}
