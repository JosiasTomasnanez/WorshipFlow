import { useSyncExternalStore } from "react";
import { ON_DESK } from "./shell";

/** Existe solo en Chrome, Edge y parecidos. En iPhone se instala a mano desde Compartir. */
interface InstallEvent extends Event {
  prompt(): Promise<void>;
}

let offer: InstallEvent | null = null;
const listeners = new Set<() => void>();
const update = (next: InstallEvent | null) => {
  offer = next;
  for (const listener of listeners) listener();
};

// El navegador avisa una sola vez, apenas abre: hay que estar escuchando desde el principio.
addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  // La que muestra el programa de la compu ya está instalada: es el programa.
  if (!ON_DESK) update(event as InstallEvent);
});
addEventListener("appinstalled", () => update(null));

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** La función que instala la app, o `null` si ya está o no se puede desde acá. */
export function useInstall(): (() => void) | null {
  const current = useSyncExternalStore(subscribe, () => offer);
  return (
    current &&
    (() => {
      void current.prompt();
      update(null);
    })
  );
}
