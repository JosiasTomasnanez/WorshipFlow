import { Trash2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Field } from "../adjust/field";
import { savedNotation } from "../song/chords";
import { missing } from "../song/score";
import { Button } from "../ui/button";
import { Page } from "../ui/page";
import { Sheet } from "../ui/sheet";
import type { Change } from "../ui/use-draft";
import { BandCard } from "./band-card";
import type { Draft } from "./draft";
import { PiecesCard } from "./pieces-card";
import { TempoCard } from "./tempo-card";
import { ToneCard } from "./tone-card";

interface EditStepProps {
  draft: Draft;
  change: Change<Draft>;
  /** Ya se había armado: ahora se la corrige. */
  built: boolean;
  /** Quedó sin armar de otra vez. */
  left: boolean;
  /** Por qué no se pudo armar. */
  problem: string | undefined;
  onBuild: () => void;
  onDiscard: () => void;
  back: ReactNode;
}

/** Todo lo que se puede elegir antes de que la banda la toque. */
export function EditStep(props: EditStepProps) {
  const { draft, change, built, left, problem, onBuild, onDiscard, back } = props;
  const { title, credits, score } = draft;
  const [notation] = useState(savedNotation);
  const [discarding, setDiscarding] = useState(false);
  const lacks = missing(score);
  const shared = { draft, change, notation };
  return (
    <Page
      wide
      back={back}
      action={
        <Button
          main
          disabled={lacks !== ""}
          onClick={onBuild}
          className="min-h-12! rounded-xl! py-2!"
        >
          {built ? "Volver a armarla" : "Armar la canción"}
        </Button>
      }
    >
      <header>
        <Field
          label="Nombre de la canción"
          value={title}
          placeholder="Nombre de la canción"
          longest={100}
          grows
          onDone={(title) => change((now) => ({ ...now, title }))}
          className="text-3xl leading-tight font-bold tracking-[-0.03em] sm:text-4xl"
        />
        <Field
          label="De quién es"
          value={credits}
          placeholder="De quién es"
          longest={120}
          onDone={(credits) => change((now) => ({ ...now, credits }))}
          className="mt-1 w-full text-lg text-soft"
        />
      </header>
      {problem && (
        <p role="alert" data-tone="no" className="text-lg leading-snug text-bright">
          {problem}
        </p>
      )}
      {lacks && (
        <p data-tone="careful" className="leading-snug text-bright">
          {lacks}
        </p>
      )}
      {/* En un celu va todo seguido, y las partes al final: es lo más largo. */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:gap-5">
        <div className="contents lg:flex lg:min-w-0 lg:flex-1 lg:flex-col lg:gap-5">
          <TempoCard {...shared} />
          <BandCard {...shared} />
          <ToneCard {...shared} />
        </div>
        <div className="contents lg:flex lg:min-w-0 lg:flex-1 lg:flex-col lg:gap-5">
          <PiecesCard {...shared} />
        </div>
      </div>
      {(left || !built) && (
        <button
          type="button"
          data-tone="no"
          aria-haspopup="dialog"
          onClick={() => setDiscarding(true)}
          className="inline-flex min-h-11 items-center gap-2.5 self-center px-4 font-semibold text-bright"
        >
          <Trash2 aria-hidden className="size-5" />
          {built ? "Dejarla como estaba" : "Empezar de nuevo"}
        </button>
      )}
      {discarding && (
        <Sheet
          title={built ? "¿Dejarla como estaba?" : "¿Empezar de nuevo?"}
          detail={
            built
              ? "Se borran los cambios que todavía no se armaron. La canción queda."
              : "Se borra lo que escribiste, y se puede pegar otra letra."
          }
          onClose={() => setDiscarding(false)}
        >
          {(close) => (
            <div className="grid gap-2">
              <Button main data-tone="no" onClick={onDiscard}>
                Borrar
              </Button>
              <Button onClick={close}>Seguir con esta</Button>
            </div>
          )}
        </Sheet>
      )}
    </Page>
  );
}
