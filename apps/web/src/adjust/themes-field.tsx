import { Plus, Tag } from "lucide-react";
import { useMemo, useState } from "react";
import { TextBox } from "../setlist/text-box";
import type { Recording } from "../song/recording";
import { isAbout, LONGEST_THEME, offered, toggled } from "../song/themes";
import { useSongs } from "../song/use-saved";
import { Button } from "../ui/button";
import { Chip } from "../ui/chip";
import { Sheet } from "../ui/sheet";
import type { Edit } from "./use-recording";

interface ThemesFieldProps {
  recording: Recording;
  edit: Edit;
}

/** De qué es la canción. Con muchas cargadas, en el inicio se eligen por tema. */
export function ThemesField({ recording, edit }: ThemesFieldProps) {
  const [open, setOpen] = useState(false);
  const { themes = [] } = recording;
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="mt-2 inline-flex min-h-11 max-w-full items-center gap-2.5 text-left font-semibold text-soft hover:text-ink"
      >
        <Tag aria-hidden className="size-4.5 shrink-0" />
        <span className="min-w-0 wrap-anywhere">
          {themes.length > 0 ? themes.join(" · ") : "Ponerle un tema"}
        </span>
      </button>
      {open && <ThemesSheet recording={recording} edit={edit} onClose={() => setOpen(false)} />}
    </>
  );
}

function ThemesSheet({ recording, edit, onClose }: ThemesFieldProps & { onClose: () => void }) {
  const songs = useSongs();
  // Uno recién inventado también se ofrece, aunque lo saquen: puede haber sido sin querer.
  const [invented, setInvented] = useState<readonly string[]>([]);
  const [text, setText] = useState("");
  const all = useMemo(
    () => offered([...(songs ?? []), recording, { themes: invented }]),
    [songs, recording, invented],
  );
  const toggle = (theme: string) => edit((now) => ({ ...now, themes: toggled(now.themes, theme) }));
  const add = () => {
    const theme = text.trim().replace(/\s+/g, " ");
    if (!theme) return;
    setInvented((now) => [...now, theme]);
    if (!isAbout(recording, theme)) toggle(theme);
    setText("");
  };
  return (
    <Sheet
      title="Temas"
      detail="Para encontrarla: en el inicio y al armar un repertorio se elige por tema."
      onClose={onClose}
    >
      {(close) => (
        <div className="space-y-5">
          <div className="flex flex-wrap gap-2">
            {all.map((theme) => (
              <Chip key={theme} on={isAbout(recording, theme)} onClick={() => toggle(theme)}>
                {theme}
              </Chip>
            ))}
          </div>
          <form
            className="flex items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              add();
            }}
          >
            <div className="min-w-0 flex-1">
              <TextBox
                label="Otro"
                value={text}
                placeholder="Por ejemplo, Jóvenes"
                longest={LONGEST_THEME}
                onChange={setText}
              />
            </div>
            <button
              type="submit"
              aria-label="Agregar el tema"
              disabled={!text.trim()}
              className="key grid size-13 shrink-0 place-items-center rounded-xl disabled:opacity-40"
            >
              <Plus aria-hidden className="size-5" />
            </button>
          </form>
          <Button main className="w-full" onClick={close}>
            Listo
          </Button>
        </div>
      )}
    </Sheet>
  );
}
