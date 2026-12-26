import { type RefObject, useRef } from "react";
import { useFrame } from "./use-frame";

/** Escribe en `--done` cuánto se recorrió, de 0 a 1, en cada cuadro y sin volver a armar nada. */
export function useProgress<T extends HTMLElement>(measure: () => number): RefObject<T | null> {
  const element = useRef<T>(null);
  useFrame(() => element.current?.style.setProperty("--done", measure().toFixed(4)));
  return element;
}
