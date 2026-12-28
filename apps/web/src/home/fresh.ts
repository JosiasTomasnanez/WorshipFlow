import { useEffect, useState } from "react";

let opened = false;

/** Si es la primera pantalla desde que se abrió la app. Lo que entra con movimiento lo hace una sola vez. */
export function useFresh() {
  const [fresh] = useState(!opened);
  useEffect(() => {
    opened = true;
  }, []);
  return fresh;
}
