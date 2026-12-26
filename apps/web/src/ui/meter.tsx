import { useRef } from "react";
import { useFrame } from "./use-frame";

/** Lo más bajo que muestra el medidor, en decibeles. */
const FLOOR = -48;
/** Cuánto se queda la marca en lo más alto, en milisegundos, y en cuántos después baja de punta a punta. */
const HOLD = 1200;
const FALL = 1500;
/** El limitador no deja pasar de acá: si llega, ya está bajando el volumen. */
const LIMIT = 0.885;

const share = (level: number) =>
  level <= 0 ? 0 : Math.min(1, Math.max(0, 1 - (20 * Math.log10(level)) / FLOOR));

interface MeterProps {
  /** Lo que está sonando en este momento, de 0 a 1. */
  level: () => number;
  className?: string;
}

/** Una luz que sube y baja con el sonido. */
export function Meter({ level, className = "" }: MeterProps) {
  const light = useRef<HTMLSpanElement>(null);
  useFrame(() => {
    if (light.current) light.current.style.transform = `scaleX(${share(level()).toFixed(3)})`;
  });
  return (
    <span aria-hidden className={`block overflow-hidden rounded-full bg-white/10 ${className}`}>
      <span
        ref={light}
        className="block size-full origin-left rounded-full bg-bright"
        style={{ transform: "scaleX(0)" }}
      />
    </span>
  );
}

/** El de una consola: parado, y con una marca que se queda un momento en lo más alto. */
export function PeakMeter({ level, className = "" }: MeterProps) {
  const light = useRef<HTMLSpanElement>(null);
  const mark = useRef<HTMLSpanElement>(null);
  const top = useRef({ share: 0, at: 0, limited: 0 });
  useFrame(() => {
    if (!light.current || !mark.current) return;
    const [now, heard] = [performance.now(), level()];
    const height = share(heard);
    const { at, share: before, limited } = top.current;
    const fallen = before - Math.max(0, now - at - HOLD) / FALL;
    if (height >= fallen) top.current = { ...top.current, share: height, at: now };
    if (heard >= LIMIT) top.current.limited = now;
    const peak = Math.max(height, fallen);
    light.current.style.transform = `scaleY(${height.toFixed(3)})`;
    mark.current.style.transform = `translateY(${((1 - peak) * 100).toFixed(1)}%)`;
    mark.current.style.opacity = peak > 0 ? "1" : "0";
    mark.current.dataset.tone = limited > 0 && now - limited < HOLD ? "no" : "base";
  });
  return (
    <span
      aria-hidden
      className={`pointer-events-none block overflow-hidden rounded-[2px] bg-white/10 ${className}`}
    >
      <span
        ref={light}
        className="absolute inset-0 origin-bottom bg-bright"
        style={{ transform: "scaleY(0)" }}
      />
      {/* Mide lo mismo que el medidor: así, corrida un porcentaje, la raya de arriba queda en su lugar. */}
      <span
        ref={mark}
        data-tone="base"
        className="absolute inset-0 border-t-2 border-bright"
        style={{ opacity: 0 }}
      />
    </span>
  );
}
