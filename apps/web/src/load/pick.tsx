import type { LucideIcon } from "lucide-react";
import type { Chosen } from "./collect";

/** Los tipos generales van porque un celu puede no saber qué es un archivo, y sin ellos lo muestra apagado. */
const ACCEPT = [
  "audio/*",
  "application/zip",
  "application/x-zip-compressed",
  "application/octet-stream",
  ".zip,.wav,.aif,.aiff,.flac,.mp3,.m4a,.aac",
].join();

const chosen = (files: FileList | null): Chosen[] =>
  [...(files ?? [])].map((file) => ({ path: file.webkitRelativePath || file.name, file }));

interface PickProps {
  id: string;
  icon: LucideIcon;
  main?: boolean;
  folder?: boolean;
  /** Justo antes de que el navegador pida elegir. */
  onAsk?: () => void;
  onPick: (chosen: Promise<readonly Chosen[]>) => void;
  children: string;
}

/** El botón del navegador para elegir archivos no se puede cambiar: se usa el suyo, con otra cara. */
export const Pick = ({ id, icon: Icon, main, folder, onAsk, onPick, children }: PickProps) => (
  <label
    htmlFor={id}
    className={`inline-flex min-h-14 cursor-pointer items-center justify-center gap-3 rounded-2xl px-6 py-3 text-lg leading-tight font-semibold tracking-tight transition active:scale-[0.98] has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-bright ${main ? "key-lit" : "key"}`}
  >
    <Icon aria-hidden className="size-6 shrink-0" />
    {children}
    <input
      id={id}
      type="file"
      multiple
      accept={folder ? undefined : ACCEPT}
      {...(folder && { webkitdirectory: "" })}
      onClick={onAsk}
      onChange={({ currentTarget }) => {
        const picked = chosen(currentTarget.files);
        // Si no, elegir otra vez lo mismo no haría nada.
        currentTarget.value = "";
        if (picked.length > 0) onPick(Promise.resolve(picked));
      }}
      className="sr-only"
    />
  </label>
);
