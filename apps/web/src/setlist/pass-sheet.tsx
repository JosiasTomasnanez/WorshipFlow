import { Blend, Link2, type LucideIcon, Pause, Play } from "lucide-react";
import { PASSES, type Pass } from "../song/setlist";
import { Sheet } from "../ui/sheet";

export const PASS_ICONS: Record<Pass, LucideIcon> = {
  wait: Pause,
  go: Play,
  join: Link2,
  blend: Blend,
};

interface PassSheetProps {
  /** La que termina. */
  title: string;
  value: Pass;
  onChoose: (pass: Pass) => void;
  onClose: () => void;
}

/** Cómo se pasa de una canción a la que sigue. */
export const PassSheet = ({ title, value, onChoose, onClose }: PassSheetProps) => (
  <Sheet title="Al terminar" detail={title} onClose={onClose}>
    {(close) => (
      <div className="grid gap-2">
        {PASSES.map(({ value: pass, name, detail }) => {
          const Icon = PASS_ICONS[pass];
          return (
            <button
              key={pass}
              type="button"
              aria-pressed={pass === value}
              onClick={() => {
                onChoose(pass);
                close();
              }}
              className="key grid grid-cols-[auto_1fr] items-center gap-x-4 rounded-2xl px-4 py-3.5 text-left aria-pressed:key-lit"
            >
              <Icon aria-hidden className="size-6" />
              <span>
                <span className="block text-lg leading-tight font-semibold">{name}</span>
                <span className="mt-1 block text-[0.9375rem] leading-snug opacity-75">
                  {detail}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    )}
  </Sheet>
);
