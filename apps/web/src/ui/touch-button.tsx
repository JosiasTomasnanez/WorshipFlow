import { type ComponentProps, useEffect, useLayoutEffect, useRef } from "react";
import { DOUBLE_TAP, SAME_SPOT } from "./press";

const touches = {
  /** La pantalla ya está: un botón que aparece ahora ocupa el lugar de otro. */
  settled: false,
  /** Hay un dedo apoyado, o se levantó recién y falta su clic. */
  down: false,
  last: { x: 0, y: 0, time: Number.NEGATIVE_INFINITY },
  /** Cuál es. Los toques seguidos en el mismo lugar son un solo gesto. */
  gesture: 0,
};

/** Va una vez, en la pantalla donde están estos botones. */
export function useSteadyButtons() {
  useEffect(() => {
    const down = ({ clientX: x, clientY: y }: PointerEvent) => {
      const { last } = touches;
      const time = performance.now();
      const near = Math.hypot(x - last.x, y - last.y) <= SAME_SPOT;
      if (!near || time - last.time > DOUBLE_TAP) touches.gesture++;
      touches.last = { x, y, time };
      touches.down = true;
    };
    const up = () => {
      touches.down = false;
    };
    touches.settled = true;
    addEventListener("pointerdown", down, true);
    addEventListener("pointercancel", up);
    addEventListener("click", up);
    return () => {
      touches.settled = false;
      removeEventListener("pointerdown", down, true);
      removeEventListener("pointercancel", up);
      removeEventListener("click", up);
    };
  }, []);
}

export interface TouchButtonProps extends Omit<ComponentProps<"button">, "onClick"> {
  /** Qué hace. Si cambia solo o por un toque ahí mismo, por un rato no se lo puede tocar. */
  means: string;
  /**
   * Responde al apoyar el dedo, sin esperar a que se levante: tocando en vivo esa décima se nota, y un
   * dedo que resbala no pierde el toque.
   */
  onPress?: (() => void) | undefined;
  /** Responde al levantarlo: para lo que se desliza, y para lo que enciende el audio. */
  onTap?: (() => void) | undefined;
}

/**
 * Un botón que no confunde un toque con otro. Muchos cambian solos, justo cuando se los está por tocar:
 * al terminar la canción, donde estaba «Una vez más» aparece «Empezar». El dedo que venía en camino, o
 * el segundo de un doble toque, no puede hacer algo que nadie leyó.
 */
export function TouchButton({ means, onPress, onTap, disabled, ...rest }: TouchButtonProps) {
  /** Cuándo cambió lo que hace, y con qué gesto. Si cambió solo, con ninguno. */
  const change = useRef({ at: Number.NEGATIVE_INFINITY, gesture: null as number | null });
  /** Lo que decía el botón cuando se apoyó el dedo. */
  const meant = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: se cuenta desde que cambió lo que hace.
  useLayoutEffect(() => {
    if (!touches.settled) return;
    const at = performance.now();
    const alone = at - touches.last.time > DOUBLE_TAP;
    change.current = { at, gesture: alone ? null : touches.gesture };
  }, [means]);
  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={(event) => {
        // El navegador avisa del dedo también en un botón apagado.
        const { at, gesture } = change.current;
        // Quien lo cambió tocando y ahora toca otra vez, en otro lado, ya cuenta con eso.
        const same = gesture === null || gesture === touches.gesture;
        const late = same && performance.now() - at < DOUBLE_TAP;
        meant.current = event.button !== 0 || disabled || late ? null : means;
        if (meant.current) onPress?.();
      }}
      onClick={(event) => {
        const landed = meant.current === means;
        meant.current = null;
        // Con el teclado o un lector de pantalla no hay dedo que caiga en otro lado.
        if (event.detail === 0 || !touches.down) (onPress ?? onTap)?.();
        else if (landed) onTap?.();
      }}
      {...rest}
    />
  );
}
