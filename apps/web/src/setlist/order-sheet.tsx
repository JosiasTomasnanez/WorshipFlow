import { ChevronRight, ListOrdered, PencilLine, Plus, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import type { Form } from "../home/glance";
import { Strip } from "../home/strip";
import { calledIn, LONGEST_TITLE, ONCE, offered } from "../song/arrangements";
import { Button } from "../ui/button";
import { Sheet } from "../ui/sheet";
import { minutes } from "../ui/time";
import { TextBox } from "./text-box";

const NAMES = ["Corto", "Largo", "Para empezar", "Para terminar", "Ofrenda", "Ministración"];

interface OrderSheetProps {
  /** Dónde vale lo que elijan. */
  detail?: string;
  /** Todos los que tiene la canción. El de siempre va primero. */
  forms: readonly Form[];
  /** En cuál va. */
  value?: string | undefined;
  /** El repertorio desde el que se lo elige: ahí puede haber uno solo para esa vez. */
  setlist?: string | undefined;
  /** Sin esto no se elige ninguno: es para cambiarlos. */
  onChoose?: (id: string | undefined) => void;
  onArrange: (id: string | undefined) => void;
  /** Armar uno, que empieza igual al que va. */
  onAdd: (name: string, once: boolean) => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
  onClose: () => void;
}

/** Lo que se ve: la lista, uno solo, o el nombre para uno nuevo. */
type View = "list" | "new" | Form;

/** En qué orden va una canción: el de siempre, o alguno de los que armaron. */
export function OrderSheet(props: OrderSheetProps) {
  const { detail, forms, value, setlist, onChoose, onArrange, onAdd, onClose } = props;
  const shown = offered(forms, setlist, value);
  // Sin ninguno para elegir, lo único que se puede hacer es armar uno.
  const [view, setView] = useState<View>(shown.length > 1 ? "list" : "new");
  if (view === "new") {
    return (
      <NewOrder
        like={calledIn(
          shown.find(({ id }) => id === value),
          setlist,
        )}
        taken={shown.map(({ name }) => name)}
        // Si ya hay uno, se lo cambia: dos con el mismo nombre no se distinguirían.
        once={setlist !== undefined && shown.every((form) => form.setlist !== setlist)}
        onAdd={onAdd}
        onClose={onClose}
      />
    );
  }
  if (view !== "list") return <OneOrder {...props} form={view} />;
  return (
    <Sheet title="En qué orden va" {...(detail && { detail })} onClose={onClose}>
      {(close) => {
        const change = (form: Form) => {
          if (form.id !== undefined) return setView(form);
          close();
          onArrange(undefined);
        };
        return (
          <div className="space-y-4">
            <ul aria-label="Órdenes" className="grid gap-2">
              {shown.map((form) => {
                const { id, parts } = form;
                const name = calledIn(form, setlist);
                const here = onChoose && id === value;
                return (
                  <li
                    key={id ?? ""}
                    className={`flex overflow-hidden rounded-2xl inset-ring ${here ? "bg-white/14 inset-ring-soft" : "bg-deep inset-ring-line"}`}
                  >
                    <button
                      type="button"
                      aria-pressed={here}
                      onClick={() => {
                        if (!onChoose) return change(form);
                        if (!here) onChoose(id);
                        close();
                      }}
                      className="min-w-0 flex-1 p-3.5 pr-2 text-left outline-offset-[-3px] transition hover:bg-white/4 active:bg-white/8"
                    >
                      <span className="flex items-baseline gap-2.5">
                        <span className="min-w-0 text-lg leading-tight font-semibold tracking-tight wrap-anywhere">
                          {name}
                        </span>
                        <span className="shrink-0 font-mono text-[0.8125rem] text-soft">
                          {size(form)}
                        </span>
                      </span>
                      <Strip parts={parts} className="mt-2.5 h-8" />
                    </button>
                    {onChoose ? (
                      <button
                        type="button"
                        aria-label={`Cambiar ${name}`}
                        onClick={() => change(form)}
                        className="grid w-14 shrink-0 place-items-center text-soft outline-offset-[-3px] transition hover:bg-white/4 hover:text-ink active:bg-white/8"
                      >
                        <PencilLine aria-hidden className="size-5.5" />
                      </button>
                    ) : (
                      <ChevronRight
                        aria-hidden
                        className="mr-3 size-5 shrink-0 self-center text-soft"
                      />
                    )}
                  </li>
                );
              })}
            </ul>
            <Button icon={Plus} onClick={() => setView("new")} className="w-full">
              Armar otro
            </Button>
          </div>
        );
      }}
    </Sheet>
  );
}

const size = ({ parts, seconds }: Form) =>
  `${parts.length === 1 ? "1 parte" : `${parts.length} partes`} · ${minutes(seconds)}`;

interface NewOrderProps extends Pick<OrderSheetProps, "onAdd" | "onClose"> {
  /** Igual a cuál empieza. */
  like: string;
  /** Los nombres que ya están usados. */
  taken: readonly string[];
  /** Puede ser solo para este repertorio. */
  once: boolean;
}

/** Primero el nombre, que casi siempre es un toque, y después se lo arma. */
function NewOrder({ like, taken, once, onAdd, onClose }: NewOrderProps) {
  const [other, setOther] = useState("");
  return (
    <Sheet
      title="Armar otro orden"
      detail={`Empieza igual que «${like}», y lo cambiás. Los demás quedan como están.`}
      onClose={onClose}
    >
      {(close) => {
        const add = (name: string, once = false) => {
          close();
          onAdd(name, once);
        };
        return (
          <>
            {once && (
              <Button onClick={() => add(ONCE, true)} className="w-full">
                Solo para esta vez
              </Button>
            )}
            <fieldset aria-label="Con nombre" className="grid grid-cols-2 gap-2">
              <legend className="mb-2 font-semibold">
                {once ? "O con un nombre, para usarlo otras veces" : "Cómo se va a llamar"}
              </legend>
              {NAMES.filter((name) => !taken.includes(name)).map((name) => (
                <Button key={name} onClick={() => add(name)} className="px-3! text-base!">
                  {name}
                </Button>
              ))}
            </fieldset>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                add(other);
              }}
            >
              <TextBox
                label="Otro nombre"
                value={other}
                placeholder="Por ejemplo, con testimonio"
                longest={LONGEST_TITLE}
                onChange={setOther}
              />
              <Button type="submit" main disabled={!other.trim()} className="mt-3 w-full">
                Listo
              </Button>
            </form>
          </>
        );
      }}
    </Sheet>
  );
}

interface OneOrderProps extends OrderSheetProps {
  form: Form;
}

/** Uno de los que armaron: se le cambia el nombre o el orden, o se lo borra. */
function OneOrder({ form, setlist, onArrange, onRename, onRemove, onClose }: OneOrderProps) {
  const { id = "", name, setlist: own } = form;
  const special = own !== undefined;
  const [text, setText] = useState(special ? "" : name);
  const [removing, setRemoving] = useState(false);
  const done = useRef(false);
  /** Al salir, de la manera que sea. */
  const rename = () => {
    const next = text.trim();
    if (!done.current && next && (special || next !== name)) onRename(id, next);
    done.current = true;
  };
  return (
    <Sheet
      title={calledIn(form, setlist)}
      detail={size(form)}
      onClose={() => {
        rename();
        onClose();
      }}
    >
      {(close) =>
        removing ? (
          <div className="grid gap-3">
            <p className="text-lg leading-snug">
              ¿Borrar este orden? Donde lo usaban, la canción va a ir como siempre.
            </p>
            <Button
              main
              data-tone="no"
              onClick={() => {
                done.current = true;
                onRemove(id);
                close();
              }}
            >
              Borrar
            </Button>
            <Button onClick={() => setRemoving(false)}>Dejarlo</Button>
          </div>
        ) : (
          <div className="space-y-5">
            <TextBox
              label={special ? "Ponele un nombre, para usarlo otras veces" : "Cómo se llama"}
              value={text}
              placeholder={special ? "Por ejemplo, Corto" : name}
              longest={LONGEST_TITLE}
              onChange={setText}
            />
            <Button
              icon={ListOrdered}
              className="w-full"
              onClick={() => {
                rename();
                close();
                onArrange(id);
              }}
            >
              Cambiar el orden
            </Button>
            <button
              type="button"
              data-tone="no"
              onClick={() => setRemoving(true)}
              className="flex min-h-11 w-full items-center justify-center gap-2.5 font-semibold text-bright"
            >
              <Trash2 aria-hidden className="size-5" />
              Borrarlo
            </button>
          </div>
        )
      }
    </Sheet>
  );
}
