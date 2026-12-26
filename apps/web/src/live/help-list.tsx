export interface Help {
  name: string;
  does: string;
  /** Cómo se llama en Secuencias, para quien viene de ahí. */
  known?: string;
}

export const HelpList = ({ entries }: { entries: readonly Help[] }) => (
  <dl className="space-y-3.5">
    {entries.map(({ name, does, known }) => (
      <div key={name}>
        <dt className="flex items-baseline justify-between gap-3 font-semibold">
          {name}
          {known && <span className="shrink-0 text-sm font-medium text-soft">{known}</span>}
        </dt>
        <dd className="mt-0.5 text-soft text-pretty">{does}</dd>
      </div>
    ))}
  </dl>
);
