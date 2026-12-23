import { useSyncExternalStore } from "react";
import { shell } from "./shell";

/** Si la app ya se puede abrir sin internet: `no` es que no se pudo guardar entera. */
export type Offline = "yes" | "saving" | "no";

/** La de Android ya trae todo, y mientras se programa no se guarda nada. */
const COMPLETE = shell !== null || import.meta.env.DEV;

let state: Offline = COMPLETE ? "yes" : "saving";
const listeners = new Set<() => void>();
const update = (next: Offline) => {
  state = next;
  for (const listener of listeners) listener();
};

/** Seguidas, desde la última vez que volvió internet. */
let failures = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

const again = () => {
  if (state === "no" && document.visibilityState === "visible") void save();
};

/**
 * Vuelve a probar sola: en un equipo exigido, Safari a veces no la guarda a la primera. Cada vez espera
 * más, porque si lo que falta es lugar sería bajarla entera una y otra vez.
 */
function fail() {
  update("no");
  clearTimeout(timer);
  timer = setTimeout(again, 1000 * Math.min(2 * 4 ** failures++, 1800));
}

/**
 * Guarda la app en el equipo. Si la primera descarga se corta, el navegador la descarta sin decir nada:
 * hay que volver a pedirla, y avisar que todavía falta. Con una versión ya guardada solo busca la nueva.
 */
async function save() {
  try {
    const { active, installing, waiting } = await navigator.serviceWorker.register("/sw.js");
    if (active) return update("yes");
    update("saving");
    const worker = installing ?? waiting;
    const follow = () => {
      if (worker?.state === "activated") update("yes");
      if (worker?.state === "redundant") fail();
    };
    worker?.addEventListener("statechange", follow);
    follow();
  } catch {
    // Sin internet, o en una ventana que no deja guardar.
    fail();
  }
}

if (!COMPLETE) {
  // Recién cuando se terminó de abrir: primero que aparezca la pantalla.
  if (document.readyState === "complete") void save();
  else addEventListener("load", () => void save(), { once: true });
  addEventListener("online", () => {
    failures = 0;
    again();
  });
  document.addEventListener("visibilitychange", again);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const offline = () => state;
export const useOffline = () => useSyncExternalStore(subscribe, offline);
