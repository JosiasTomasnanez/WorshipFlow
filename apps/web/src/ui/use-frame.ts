import { useEffect, useRef } from "react";

/** Llama a `draw` en cada cuadro de pantalla. */
export function useFrame(draw: () => void) {
  const latest = useRef(draw);
  latest.current = draw;
  useEffect(() => {
    let frame = requestAnimationFrame(function next() {
      latest.current();
      frame = requestAnimationFrame(next);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
}
