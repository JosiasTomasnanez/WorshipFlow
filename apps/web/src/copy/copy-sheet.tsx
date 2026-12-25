import { Button } from "../ui/button";
import { Sheet } from "../ui/sheet";
import { CarryButton, type Make, sends, useCarry } from "./carry";

interface CopySheetProps {
  title: string;
  /** Qué lleva el archivo. */
  detail: string;
  make: Make;
  onClose: () => void;
}

/** Llevar una canción o un repertorio a otro equipo, en un archivo. */
export function CopySheet({ title, detail, make, onClose }: CopySheetProps) {
  const carry = useCarry(make);
  return (
    <Sheet title={title} detail={detail} onClose={onClose}>
      {(close) => (
        <div className="space-y-6">
          <ol className="grid gap-3 leading-snug">
            <Step number={1}>
              {sends
                ? "Guardá el archivo, o mandalo por donde te quede cómodo."
                : "Guardá el archivo y pasalo al otro equipo: por WhatsApp, Drive o un cable."}
            </Step>
            <Step number={2}>
              Allá, abrí la app, entrá a «Cargar una canción» y elegí ese archivo, sin
              descomprimirlo. En la app de Android alcanza con tocarlo.
            </Step>
          </ol>
          <CarryButton carry={carry} />
          <p className="text-[0.9375rem] leading-snug text-soft">
            También sirve de respaldo: si a este equipo le pasa algo, con el archivo se recupera
            todo.
          </p>
          {(carry.saved === "sent" || carry.state.step === "failed") && (
            <Button onClick={close} className="w-full">
              Listo
            </Button>
          )}
        </div>
      )}
    </Sheet>
  );
}

const Step = ({ number, children }: { number: number; children: string }) => (
  <li className="flex gap-3">
    <span
      aria-hidden
      className="grid size-7 shrink-0 place-items-center rounded-full bg-white/8 text-sm font-bold"
    >
      {number}
    </span>
    <span className="pt-0.5">{children}</span>
  </li>
);
