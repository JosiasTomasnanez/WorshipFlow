import type { ButtonHTMLAttributes, MouseEvent, PointerEvent } from "react";

/** Cómo responde un botón. */
export type Reaction = (action: () => void) => ButtonHTMLAttributes<HTMLButtonElement>;

/**
 * Responde al apoyar el dedo, sin esperar a que se levante: tocando en vivo esa décima se nota, y
 * un dedo que resbala no pierde el toque. El clic queda para el teclado y los lectores de pantalla.
 */
export const press: Reaction = (action) => ({
  onPointerDown: (event: PointerEvent) => {
    if (event.button === 0) action();
  },
  onClick: (event: MouseEvent) => {
    if (event.detail === 0) action();
  },
});

/** Para lo que se desliza: apoyar el dedo para correr la lista no es tocar un botón. */
export const tap: Reaction = (action) => ({ onClick: action });
