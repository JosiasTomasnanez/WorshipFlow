import type { MouseEvent, PointerEvent } from "react";

/**
 * Responde al apoyar el dedo, sin esperar a que se levante: tocando en vivo esa décima se nota, y
 * un dedo que resbala no pierde el toque. El clic queda para el teclado y los lectores de pantalla.
 */
export const press = (action: () => void) => ({
  onPointerDown: (event: PointerEvent) => {
    if (event.button === 0) action();
  },
  onClick: (event: MouseEvent) => {
    if (event.detail === 0) action();
  },
});
