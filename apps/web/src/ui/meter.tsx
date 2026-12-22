import { useRef } from "react";
import { useFrame } from "./use-frame";

/** Lo más bajo que muestra el medidor, en decibeles. */
const FLOOR = -48;

const share = (level: number) =>
  level <= 0 ? 0 : Math.min(1, Math.max(0, 1 - (20 * Math.log10(level)) / FLOOR));

interface MeterProps {
  /** Lo que está sonando en este momento, de 0 a 1. */
  level: () => number;
  upright?: boolean;
  className?: string;
}

/** Una luz que sube y baja con el sonido. */
export function Meter({ level, upright, className = "" }: MeterProps) {
  const light = useRef<HTMLSpanElement>(null);
  const axis = upright ? "scaleY" : "scaleX";
  useFrame(() => {
    if (light.current) light.current.style.transform = `${axis}(${share(level()).toFixed(3)})`;
  });
  return (
    <span aria-hidden className={`block overflow-hidden rounded-full bg-white/10 ${className}`}>
      <span
        ref={light}
        className={`block size-full rounded-full bg-bright ${upright ? "origin-bottom" : "origin-left"}`}
        style={{ transform: `${axis}(0)` }}
      />
    </span>
  );
}
