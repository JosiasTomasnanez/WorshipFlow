import { useEffect } from "react";

/** Mantiene la pantalla encendida mientras `active`. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let done = false;
    const request = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const granted = await navigator.wakeLock.request("screen");
        if (done) void granted.release();
        else lock = granted;
      } catch {
        // Con la batería muy baja el equipo se niega, y no hay nada que hacer desde acá.
      }
    };
    void request();
    // El sistema la suelta al cambiar de app, y no la devuelve solo.
    document.addEventListener("visibilitychange", request);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", request);
      void lock?.release();
    };
  }, [active]);
}
