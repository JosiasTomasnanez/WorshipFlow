import { TriangleAlert, Volume2 } from "lucide-react";
import type { Route } from "../audio/protocol";
import { Name } from "../ui/name";
import { choices, routeName, type Taken } from "./spread";

interface OutputRowsProps {
  /** Sin `route` es una familia que va repartida: cada pista por el suyo. */
  rows: readonly { id: string; name: string; route: Route | null }[];
  outputs: number;
  /** El del código de tiempo: no se lo puede elegir. */
  taken: Taken;
  onChange: (id: string, route: Route) => void;
  /** La que está sonando para probar. */
  sounding?: string | null;
  /** Hace oír algo por ahí, para ver en qué canal de la consola aparece. */
  onTry?: (id: string, route: Route) => void;
}

const keyOf = ({ left, right }: Route) => `${left} ${right}`;

/** Por qué canales de la consola sale cada cosa. */
export function OutputRows({ rows, outputs, taken, onChange, sounding, onTry }: OutputRowsProps) {
  const every = choices(outputs, taken);
  return (
    <ul className="grid grid-cols-1 gap-2">
      {rows.map(({ id, name, route }) => (
        <li
          key={id}
          className="flex min-h-13 items-center gap-3 rounded-xl bg-deep py-1.5 pr-1.5 pl-3.5 inset-ring inset-ring-line"
        >
          <span className="min-w-0 flex-1 font-semibold tracking-tight wrap-anywhere">
            <Name>{name}</Name>
          </span>
          <select
            aria-label={`Por dónde sale ${name}`}
            value={route ? keyOf(route) : ""}
            onChange={({ target: { value } }) => {
              const chosen = every.find((one) => keyOf(one) === value);
              if (chosen) onChange(id, chosen);
            }}
            className="h-10 w-28 shrink-0 rounded-lg bg-raised pr-8 pl-3 text-base inset-ring inset-ring-line"
          >
            {!route && <option value="">Varios</option>}
            {every.map((one) => (
              <option key={keyOf(one)} value={keyOf(one)}>
                {routeName(one)}
              </option>
            ))}
          </select>
          {onTry && route && (
            <button
              type="button"
              aria-label={`Probar ${name}`}
              aria-pressed={sounding === id}
              onClick={() => onTry(id, route)}
              className="key grid size-10 shrink-0 place-items-center rounded-lg aria-pressed:key-lit"
            >
              <Volume2 aria-hidden className="size-5" />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

const together = new Intl.ListFormat("es");

/** Es fácil de hacer sin querer, y el click se oiría en toda la iglesia. */
export const MixedUp = ({ names }: { names: readonly string[] }) =>
  names.length > 0 && (
    <p data-tone="careful" role="alert" className="flex gap-2.5 text-[0.9375rem] leading-snug">
      <TriangleAlert aria-hidden className="mt-0.5 size-4.5 shrink-0 text-bright" />
      {`${together.format(names)}: ${names.length === 1 ? "sale" : "salen"} por un canal del click o de la voz guía. Donde se oiga una cosa se va a oír la otra.`}
    </p>
  );
