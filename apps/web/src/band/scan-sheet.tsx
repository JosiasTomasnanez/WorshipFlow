import { useEffect, useRef, useState } from "react";
import { Sheet } from "../ui/sheet";
import { type Address, readCode, readHost } from "./address";
import { CameraError, type CameraProblem, scan } from "./camera";

const TROUBLE: Record<CameraProblem | "other", string> = {
  denied:
    "La app no tiene permiso para usar la cámara. Dáselo en los ajustes del equipo, o escribí el código.",
  missing: "Este equipo no tiene cámara. Escribí el código.",
  failed:
    "No pude usar la cámara. Si la tiene abierta otra app, cerrala y probá de nuevo. También podés escribir el código.",
  other: "Ese código no es de la banda. Apuntá al que muestra el equipo que dirige.",
};

interface ScanSheetProps {
  onRead: (address: Address) => void;
  onClose: () => void;
}

/** La cámara, adentro de la app: lo que lee es el mismo código que se puede escanear desde afuera. */
export function ScanSheet({ onRead, onClose }: ScanSheetProps) {
  const video = useRef<HTMLVideoElement>(null);
  const [trouble, setTrouble] = useState<keyof typeof TROUBLE>();
  const read = useRef(onRead);
  read.current = onRead;
  useEffect(() => {
    const watching = new AbortController();
    scan(video.current as HTMLVideoElement, watching.signal, (text) => {
      const [host, code] = [readHost(text), readCode(text)];
      if (!host || !code) return setTrouble("other");
      watching.abort();
      read.current({ host, code });
    }).catch((error) => {
      if (watching.signal.aborted) return;
      setTrouble(error instanceof CameraError ? error.problem : "failed");
    });
    return () => watching.abort();
  }, []);
  return (
    <Sheet
      title="Escanear el código"
      detail="Apuntá al que muestra el equipo que dirige, en «Banda conectada»."
      onClose={onClose}
    >
      {() => (
        <>
          <div className="relative aspect-square max-h-[60dvh] w-full overflow-hidden rounded-2xl bg-black">
            <video
              ref={video}
              muted
              playsInline
              aria-label="Lo que ve la cámara"
              className="size-full object-cover"
            />
            <span
              aria-hidden
              className="pointer-events-none absolute inset-[14%] rounded-3xl inset-ring-3 inset-ring-white/80"
            />
          </div>
          {/* El lugar está siempre: si aparece un aviso, no se corre nada. */}
          <p role="status" data-tone="careful" className="min-h-[4.5em] text-bright text-pretty">
            {trouble && TROUBLE[trouble]}
          </p>
        </>
      )}
    </Sheet>
  );
}
