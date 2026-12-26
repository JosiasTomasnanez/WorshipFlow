import { CircleAlert, CircleCheck, CircleX, Lightbulb, type LucideIcon } from "lucide-react";
import { PANEL } from "../ui/page";
import type { Finding } from "./verdict";

export const ICONS: Record<Finding["level"], LucideIcon> = {
  ready: CircleCheck,
  careful: CircleAlert,
  no: CircleX,
  tip: Lightbulb,
};

/** Lo que se encontró, con lo que conviene hacer. */
export function Finds({ findings }: { findings: readonly Finding[] }) {
  return (
    <ul className={`grid gap-5 ${PANEL}`}>
      {findings.map(({ level, title, advice }) => {
        const Icon = ICONS[level];
        return (
          <li
            key={title}
            data-tone={level === "tip" ? "base" : level}
            className="grid grid-cols-[1.75rem_minmax(0,1fr)] gap-3 wrap-anywhere"
          >
            <Icon aria-hidden className="mt-0.5 size-6 text-bright" />
            <div>
              <h2 className="text-lg font-semibold">{title}</h2>
              <p className="max-w-prose text-soft">{advice}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
