import { useEffect } from "react";

/**
 * Lo que se toca con el dedo o el mouse no se queda con el teclado. Si no, la barra espaciadora
 * volvería a apretar el último botón en vez de pausar, y un pedal movería la última perilla. Con el
 * tabulador se los elige igual.
 */
export function useFreeKeys() {
  useEffect(() => {
    const free = (event: MouseEvent) => {
      const { target } = event;
      if (target instanceof Element && target.closest("button, [role=slider]")) {
        event.preventDefault();
      }
    };
    addEventListener("mousedown", free);
    return () => removeEventListener("mousedown", free);
  }, []);
}
