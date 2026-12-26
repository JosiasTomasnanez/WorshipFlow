import { TriangleAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../ui/button";
import type { Cuts } from "./cuts";
import type { Program } from "./program";

const times = (count: number) => (count === 1 ? "una vez" : `${count} veces`);

const HELP =
  "Cerrá las demás apps, enchufá el cargador y sacá el ahorro de batería. Si sigue pasando, tocá «Probar este equipo» en el inicio.";

/** Con qué palabras se cuenta, y qué hacer. */
export function cutWords({ sound, tracks, better }: Cuts & { better: boolean }) {
  if (sound === 0) {
    return {
      title: `La banda se calló un instante ${times(tracks)}`,
      advice: `A este equipo le costó leer las pistas. ${HELP}`,
    };
  }
  return {
    title: `El sonido se cortó ${times(sound + tracks)}`,
    advice: better
      ? "Este equipo necesita preparar más sonido por adelantado. Ya quedó anotado, y va a ser así desde la próxima vez que lo prendas."
      : HELP,
  };
}

interface CutNoticeProps {
  program: Program;
  /** Para seguir, una vez que quedó hecho. */
  onDone: () => void;
}

/** Cuenta que hubo cortes. No aparece solo: mientras se toca, nadie tiene que leer esto. */
export function CutNotice({ program, onDone }: CutNoticeProps) {
  // Con leerlo una vez alcanza, pero mientras se lo lee no se va.
  const [news] = useState(() => program.cuts.news);
  useEffect(() => () => program.cuts.dismiss(), [program]);
  if (!news) return null;
  const { title, advice } = cutWords(news);
  return (
    <section
      data-tone="careful"
      className="rounded-[1.125rem] bg-deep p-4 inset-ring inset-ring-line"
    >
      <h3 className="flex gap-2.5 text-lg leading-tight font-semibold">
        <TriangleAlert aria-hidden className="mt-px size-5 shrink-0 text-bright" />
        {title}
      </h3>
      <p className="mt-2 text-soft">{advice}</p>
      {news.better && !program.sounding && (
        <Button
          onClick={() => {
            program.reopen();
            onDone();
          }}
          className="mt-3 w-full min-h-12! text-base!"
        >
          Hacerlo ahora
        </Button>
      )}
    </section>
  );
}
