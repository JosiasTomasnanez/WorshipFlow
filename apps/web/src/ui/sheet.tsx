import { X } from "lucide-react";
import { type MouseEvent, type PointerEvent, type ReactNode, useLayoutEffect, useRef } from "react";
import { DOUBLE_TAP, SAME_SPOT } from "./press";

interface SheetProps {
  title: string;
  detail?: string;
  onClose: () => void;
  /** Las teclas llegan también a la pantalla de atrás. */
  letKeys?: boolean;
  /** Recibe cómo cerrarlo desde adentro. */
  children: (close: () => void) => ReactNode;
}

/** Cuándo se fue el último. */
let left = Number.NEGATIVE_INFINITY;
/** Si se fue hace menos que esto, en milisegundos, el que se abre lo reemplaza: ya estaba ahí, y no vuelve a entrar. */
const SWAP = 80;

/** El último toque en toda la pantalla. */
let touched = { x: 0, y: 0, at: Number.NEGATIVE_INFINITY };
// En las pruebas que no abren un navegador no hay dónde tocar.
globalThis.addEventListener?.(
  "pointerdown",
  ({ clientX: x, clientY: y }) => {
    touched = { x, y, at: performance.now() };
  },
  true,
);

/**
 * El dedo que abrió el panel puede seguir apoyado: cuando se levanta, su clic cae acá, y no era para esto.
 *
 * El segundo de un doble toque cae en un panel que recién aparece: en lo oscuro lo cerraría, y arriba de un botón haría
 * algo que nadie leyó, como borrar la canción. Se lo deja pasar. Uno en otro lado ya es otra cosa.
 */
function useCalmStart() {
  const start = useRef({ x: 0, y: 0, at: 0, alone: false });
  /** El último dedo no era para el panel. Arranca así: el único que hay es el que lo abrió. */
  const late = useRef(true);
  useLayoutEffect(() => {
    const at = performance.now();
    // Si se abrió solo, nadie llegó a ver qué había abajo del dedo.
    start.current = { ...touched, at, alone: at - touched.at > DOUBLE_TAP };
  }, []);
  return {
    onPointerDownCapture: (event: PointerEvent) => {
      const { x, y, at, alone } = start.current;
      const same = alone || Math.hypot(event.clientX - x, event.clientY - y) <= SAME_SPOT;
      late.current = same && performance.now() - at < DOUBLE_TAP;
      if (late.current) event.stopPropagation();
      // Ya tocó otra cosa: el doble toque, si lo hubo, terminó.
      else start.current.at = Number.NEGATIVE_INFINITY;
    },
    onClickCapture: (event: MouseEvent) => {
      // Con el teclado o un lector de pantalla no hay dedo que caiga en otro lado.
      if (!late.current || event.detail === 0) return;
      event.stopPropagation();
      event.preventDefault();
    },
  };
}

/** Un panel que tapa la pantalla: desde abajo en un celu, al costado donde hay lugar. */
export function Sheet({ title, detail, onClose, letKeys = false, children }: SheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => dialog.current?.close();
  const calm = useCalmStart();
  // Antes de que se pinte nada: puede reemplazar a otra que ya estaba abierta.
  useLayoutEffect(() => {
    dialog.current?.toggleAttribute("data-swap", performance.now() - left < SWAP);
    dialog.current?.showModal();
    // El foco va al panel entero: si no, Safari recuadra el botón de cerrar.
    dialog.current?.focus();
    // Al abrirse el teclado queda poco alto: lo que se está escribiendo tiene que seguir a la vista.
    const show = () => {
      const field = document.activeElement;
      if (field instanceof HTMLInputElement) field.scrollIntoView({ block: "center" });
    };
    addEventListener("resize", show);
    return () => {
      removeEventListener("resize", show);
      left = performance.now();
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      {...calm}
      onClose={onClose}
      onClick={(event) => event.target === dialog.current && close()}
      onKeyDown={(event) => !letKeys && event.stopPropagation()}
      aria-label={title}
      // El color de atrás va escrito: hasta Chrome 122 y Safari 17.4 no le llegan los del tema.
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-3xl bg-ground text-ink inset-ring inset-ring-line outline-none backdrop:bg-[#000000a6] sm:mt-0 sm:ml-auto sm:h-dvh sm:max-h-none sm:max-w-md sm:rounded-none sm:[--from:2.5rem_0]"
    >
      <div className="screen-pad space-y-7">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">{title}</h2>
            {detail && <p className="mt-1 text-sm text-soft text-pretty">{detail}</p>}
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={close}
            className="-mt-2 -mr-2 grid size-12 shrink-0 place-items-center rounded-xl"
          >
            <X aria-hidden className="size-7" />
          </button>
        </header>
        {children(close)}
      </div>
    </dialog>
  );
}
