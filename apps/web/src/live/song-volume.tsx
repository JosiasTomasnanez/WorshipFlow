import { Minus, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../ui/button";
import { evenTrim, NOTCH } from "./evenness";
import { type Mix, TRIMS } from "./mix";

interface SongVolumeProps {
  id: string;
  mix: Mix;
  onMix: (mix: Mix) => void;
}

/** La canción entera, más fuerte o más baja que como se grabó. El click, la voz guía y el pad quedan igual. */
export function SongVolume({ id, mix, onMix }: SongVolumeProps) {
  /** Dónde quedaría pareja con las demás. */
  const [even, setEven] = useState<number | null>(null);
  useEffect(() => {
    let gone = false;
    evenTrim(id).then(
      (trim) => gone || setEven(trim),
      () => {},
    );
    return () => {
      gone = true;
    };
  }, [id]);
  const move = (by: number) => {
    const next = Math.round((mix.trim + by * NOTCH) * 100) / 100;
    onMix({ ...mix, trim: Math.min(TRIMS.most, Math.max(TRIMS.least, next)) });
  };
  const step = "key grid size-12 place-items-center rounded-lg disabled:opacity-35";
  const percent = Math.round(mix.trim * 100);
  return (
    <div>
      <fieldset
        aria-label="Volumen de la canción entera"
        className="flex items-center justify-between gap-3"
      >
        <span className="font-semibold">Toda la canción</span>
        <span className="flex items-center rounded-xl bg-deep p-1 inset-ring inset-ring-line">
          <button
            type="button"
            aria-label="Canción más baja"
            disabled={mix.trim <= TRIMS.least}
            onClick={() => move(-1)}
            className={step}
          >
            <Minus aria-hidden className="size-5" />
          </button>
          <output className="w-16 text-center text-lg font-semibold tabular-nums">{percent}</output>
          <button
            type="button"
            aria-label="Canción más fuerte"
            disabled={mix.trim >= TRIMS.most}
            onClick={() => move(1)}
            className={step}
          >
            <Plus aria-hidden className="size-5" />
          </button>
        </span>
      </fieldset>
      <p className="mt-2 text-sm text-soft text-pretty">
        {even !== null && even === mix.trim
          ? "Así suena pareja con las demás. En 100 va como se grabó."
          : "En 100 va como se grabó. El click, la voz guía y el pad no cambian."}
      </p>
      {even !== null && even !== mix.trim && (
        <Button
          onClick={() => onMix({ ...mix, trim: even })}
          className="mt-2 w-full min-h-12! text-base!"
        >
          Emparejarla con las demás
        </Button>
      )}
    </div>
  );
}
