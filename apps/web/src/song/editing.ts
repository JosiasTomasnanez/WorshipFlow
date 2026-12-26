/** La canción que está abierta para corregirla. Quien la cambie por otro lado tiene que hacerlo a través de esa pantalla. */
import type { Outlines, Recording } from "./recording";

export interface Editor {
  /** Como está ahora, aunque todavía se esté guardando. */
  now(): Recording;
  /** La cambiaron desde otro lado: se sigue corrigiendo la nueva. */
  adopt(recording: Recording, outlines: Outlines): void;
}

const editors = new Map<string, Editor>();

export const editorOf = (id: string) => editors.get(id);

/** Devuelve cómo avisar que ya no se la corrige. */
export function editing(id: string, editor: Editor) {
  editors.set(id, editor);
  return () => {
    if (editors.get(id) === editor) editors.delete(id);
  };
}
