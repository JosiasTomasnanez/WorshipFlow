import { PencilLine } from "lucide-react";
import { useState } from "react";
import { Field } from "../adjust/field";
import type { Song } from "../song/demo";
import { LONGEST_NOTE, type Notes, withNote } from "../song/notes";
import { toneOf } from "../song/tone";
import { Button } from "../ui/button";

interface NotesPartProps {
  song: Song;
  notes: Notes;
  onNotes: (notes: Notes) => void;
}

/** Un renglón por parte, para lo que uno no se quiere olvidar. Las que se llaman igual comparten el suyo. */
export function NotesPart({ song, notes, onNotes }: NotesPartProps) {
  const [open, setOpen] = useState(false);
  const parts = new Map(song.sections.map((section) => [section.name, section] as const));
  const written = [...parts.keys()].filter((name) => Object.hasOwn(notes, name)).length;
  return (
    <>
      <p className="mb-3 text-soft text-pretty">
        Para vos, en cada parte: «arpegio», «entro en la segunda vuelta». Se ven arriba de la letra,
        y solo en este equipo.
      </p>
      {open ? (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
          {[...parts].map(([name, section]) => (
            <div key={name} data-tone={toneOf(section)} className="contents">
              <span className="max-w-28 leading-tight font-semibold wrap-break-word text-bright">
                {name}
              </span>
              <Field
                label={`Tu nota en ${name}`}
                value={notes[name] ?? ""}
                longest={LONGEST_NOTE}
                onDone={(note) => onNotes(withNote(notes, name, note))}
                className="h-12 w-full rounded-xl bg-deep! px-3.5 font-medium inset-ring inset-ring-line"
              />
            </div>
          ))}
        </div>
      ) : (
        <Button
          icon={PencilLine}
          onClick={() => setOpen(true)}
          className="w-full min-h-12! text-base!"
        >
          {written > 0 ? `Ver o cambiar mis notas (${written})` : "Escribir mis notas"}
        </Button>
      )}
    </>
  );
}
