import { type ComponentProps, useEffect, useLayoutEffect, useRef } from "react";
import { DOUBLE_TAP, SAME_SPOT } from "./press";

const touches = {
  /** La pantalla ya está: un botón que aparece ahora ocupa el lugar de otro. */
  settled: false,
  /** Hay un dedo apoyado, o se levantó recién y falta su clic. */
  down: false,
  /** Este toque fue en otro lado que el anterior. */
  far: false,
  last: { x: 0, y: 0, time: Number.NEGATIVE_INFINITY },
};

/** Va una vez, en la pantalla donde están estos botones. */
export function useSteadyButtons() {
  useEffect(() => {
    const down = ({ clientX: x, clientY: y }: PointerEvent) => {
      touches.far = Math.hypot(x - touches.last.x, y - touches.last.y) > SAME_SPOT;
      touches.last = { x, y, time: performance.now() };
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
  /** Cuándo cambió lo que hace, y si cambió solo. Si fue por un toque, quien tocó ya cuenta con eso. */
  const change = useRef({ at: Number.NEGATIVE_INFINITY, alone: true });
  /** Lo que decía el botón cuando se apoyó el dedo. */
  const meant = useRef<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: se cuenta desde que cambió lo que hace.
  useLayoutEffect(() => {
    if (!touches.settled) return;
    const at = performance.now();
    change.current = { at, alone: at - touches.last.time > DOUBLE_TAP };
  }, [means]);
  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={(event) => {
        // El navegador avisa del dedo también en un botón apagado.
        const { at, alone } = change.current;
        const late = performance.now() - at < DOUBLE_TAP && (alone || !touches.far);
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
