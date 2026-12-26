import { type ReactNode, useState } from "react";
import { unpack } from "../song/recording";
import { Button } from "../ui/button";
import { PANEL, Page, Title } from "../ui/page";
import { Wave } from "../ui/wave";
import type { TrackProgress } from "./load-song";
import { LEFT } from "./reasons";

interface WorkingProps {
  /** Arriba del nombre, si hay algo que aclarar. */
  above?: string | undefined;
  title: string;
  /** Qué se está haciendo. */
  doing: string;
  tracks: readonly TrackProgress[];
  /** Ya no va pista por pista: no se sabe cuánto falta. */
  thinking?: boolean;
  /** Cuánto va, de 0 a 1, si no es la suma de las pistas. */
  part?: number;
  onCancel: () => void;
  back: ReactNode;
  /** Qué se puede hacer mientras. */
  note?: string;
}

/** Una canción mientras se la prepara, pista por pista. */
export function Working(props: WorkingProps) {
  const { above, title, doing, tracks, thinking = false, part, onCancel, back } = props;
  const { note = "Dejá la app a la vista hasta que termine." } = props;
  const parts = tracks.reduce((sum, { part }) => sum + part, 0);
  /** Sin nada que contar, la barra entera late. */
  const done = part ?? (tracks.length > 0 ? parts / tracks.length : 1);
  return (
    <Page back={back}>
      <div role="status">
        {above && <p className="mb-1 text-soft">{above}</p>}
        <Title>{title}</Title>
        <p className="mt-3 text-lg text-soft">{doing}</p>
      </div>
      <div className="flex items-center gap-4">
        <span className="block h-2 flex-1 overflow-hidden rounded-full bg-white/10">
          <span
            className={`block size-full origin-left rounded-full bg-bright transition-transform duration-200 ${thinking ? "motion-safe:animate-pulse" : ""}`}
            style={{ transform: `scaleX(${done})` }}
          />
        </span>
        <Button onClick={onCancel} className="min-h-11! px-5! py-2! text-base!">
          Cancelar
        </Button>
      </div>
      {tracks.length > 0 && (
        <ul className={`grid gap-x-8 gap-y-1 sm:grid-cols-2 ${PANEL}`}>
          {tracks.map((track, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: las pistas no cambian de lugar.
            <Track key={index} track={track} />
          ))}
        </ul>
      )}
      <p className="text-sm text-soft">{note}</p>
    </Page>
  );
}

function Track({ track: { name, part, left, outline } }: { track: TrackProgress }) {
  return (
    <li className="grid h-10 grid-cols-[minmax(0,2fr)_minmax(0,3fr)] items-center gap-3 text-sm">
      <span className={`truncate ${part === 1 && !left ? "text-ink" : "text-soft"}`}>{name}</span>
      {left ? (
        <span data-tone="careful" className="truncate text-bright">
          {LEFT[left]}
        </span>
      ) : outline ? (
        <Outline outline={outline} />
      ) : (
        <span className="block h-1 overflow-hidden rounded-full bg-white/10">
          <span
            className="block size-full origin-left bg-bright transition-transform duration-200"
            style={{ transform: `scaleX(${part})` }}
          />
        </span>
      )}
    </li>
  );
}

/** Lo que tiene grabado, apenas está lista: así se ve qué instrumento entra dónde. */
function Outline({ outline }: { outline: Uint8Array }) {
  const [values] = useState(() => {
    const loudest = unpack(outline.reduce((max, one) => Math.max(max, one), 1));
    return Array.from(outline, (byte) => 100 * Math.min(1, unpack(byte) / loudest) ** 0.7);
  });
  return <Wave values={values} bar={1.5} gap={1.5} className="h-7 text-bright/70" />;
}
