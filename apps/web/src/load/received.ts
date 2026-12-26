import { useSyncExternalStore } from "react";
import { shell } from "../ui/shell";

/**
 * Lo que mandaron a la app desde otra, como WhatsApp o Drive. Solo le llega a la de Android. No se carga solo:
 * se ofrece en «Cargar una canción», con su nombre.
 */
let names = shell?.received() ?? "";
const listeners = new Set<() => void>();

const change = (now: string) => {
  names = now;
  for (const listener of listeners) listener();
};

if (shell) {
  addEventListener("message", ({ data }) => {
    if (data !== "received" && data !== "received later") return;
    change(shell?.received() ?? "");
    // Tocando, o cargando otra, no se mueve nadie de donde está.
    if (data === "received") welcome();
  });
}

/** Lleva a donde se lo ofrece. */
export function welcome() {
  if (names && !location.hash.startsWith("#cargar")) location.hash = "cargar";
}

/** Va justo antes de que el navegador pida elegir archivos: contesta la app, con estos. */
export const handReceived = () => shell?.hand();

/** Ya se están cargando. */
export const forgetReceived = () => change("");

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Los nombres de los archivos. */
export const useReceived = (): readonly string[] =>
  useSyncExternalStore(subscribe, () => names)
    .split("\n")
    .filter(Boolean);
