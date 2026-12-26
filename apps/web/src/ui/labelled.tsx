import type { ReactNode } from "react";

/** Algo para elegir, con su nombre arriba. */
export const Labelled = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="space-y-2">
    <p className="text-[0.9375rem] text-soft">{name}</p>
    {children}
  </div>
);
