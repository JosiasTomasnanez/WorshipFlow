import { type ReactNode, useState } from "react";
import { Hint } from "../adjust/card";
import { Paper, SHEET_EXAMPLE } from "../adjust/paper";
import { Button } from "../ui/button";
import { Page, Title } from "../ui/page";

interface PasteStepProps {
  onText: (text: string) => void;
  back: ReactNode;
}

/** Lo primero: la hoja con la letra y los acordes. */
export function PasteStep({ onText, back }: PasteStepProps) {
  const [text, setText] = useState("");
  return (
    <Page back={back}>
      <Title arrived>Armar una canción</Title>
      <p className="-mt-2 max-w-prose text-lg text-soft flat:mt-0 flat:text-base">
        Pegá la letra con sus acordes. La app reconoce las partes y la toca una banda: batería,
        bajo, guitarras, piano, órgano y cuerdas.
      </p>
      <div className="space-y-3">
        <Paper
          label="Letra y acordes"
          value={text}
          rows={13}
          placeholder={SHEET_EXAMPLE}
          onChange={setText}
        />
        <Hint>
          Mantené el dedo en el recuadro y elegí Pegar. Los acordes pueden ir arriba de la letra o
          entre corchetes. Si arriba dice el nombre o el tempo, también los toma.
        </Hint>
      </div>
      <div className="grid gap-2 sm:flex">
        <Button main disabled={!text.trim()} onClick={() => onText(text)}>
          Seguir
        </Button>
        {!text.trim() && <Button onClick={() => onText("")}>Escribirla acá</Button>}
      </div>
    </Page>
  );
}
