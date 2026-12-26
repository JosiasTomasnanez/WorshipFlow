import { deviceName, isApple } from "../ui/device";
import { offline } from "../ui/offline";
import { ON_DESK, shell } from "../ui/shell";

/** Qué puede hacer este equipo, antes de hacer sonar nada. */
export interface Environment {
  /** Nombre para mostrar, como "iPhone, Safari 18.2". */
  device: string;
  apple: boolean;
  /** Lo indispensable. Si falta algo, no hay forma de tocar. */
  essentials: { webAssembly: boolean; audioThread: boolean; files: boolean };
  /** Los hilos comparten el audio. Si no, se lo pasan por mensajes, que cuesta un poco más. */
  sharedMemory: boolean;
  /** Puede mantener la pantalla encendida. */
  wakeLock: boolean;
  midi: boolean;
  /** Está agregada a la pantalla de inicio. */
  installed: boolean;
  /** Quedó guardada entera, y se puede abrir sin internet. */
  offline: boolean;
  /** El navegador prometió no borrar las pistas. */
  persisted: boolean;
  /** Espacio libre, en bytes. */
  free: number | null;
  cores: number | null;
}

/** El módulo más chico que usa instrucciones SIMD: si es válido, el motor también. */
const SIMD = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15,
  253, 98, 11,
]);

export const isInstalled = () =>
  shell !== null ||
  ON_DESK ||
  (navigator as { standalone?: boolean }).standalone === true ||
  matchMedia("(display-mode: standalone)").matches;

export async function inspect(): Promise<Environment> {
  const nav = navigator;
  return {
    device: [shell?.device(), deviceName(nav.userAgent, nav.maxTouchPoints)]
      .filter(Boolean)
      .join(", "),
    apple: isApple(nav.userAgent, nav.maxTouchPoints),
    essentials: {
      webAssembly: typeof WebAssembly === "object" && WebAssembly.validate(SIMD),
      audioThread: "AudioWorkletNode" in globalThis,
      files: await canStoreFiles(),
    },
    sharedMemory: globalThis.crossOriginIsolated === true,
    wakeLock: "wakeLock" in nav,
    midi: "requestMIDIAccess" in nav,
    installed: isInstalled(),
    offline: offline() === "yes",
    persisted: (await attempt(() => nav.storage.persist())) ?? false,
    free: await freeSpace(),
    cores: nav.hardwareConcurrency ?? null,
  };
}

async function attempt<T>(action: () => Promise<T>): Promise<T | null> {
  try {
    return await action();
  } catch {
    return null;
  }
}

/** Una ventana privada, por ejemplo, no deja guardar nada. */
const canStoreFiles = async () => (await attempt(() => navigator.storage.getDirectory())) !== null;

export async function freeSpace(): Promise<number | null> {
  const estimate = await attempt(() => navigator.storage.estimate());
  return estimate?.quota === undefined ? null : estimate.quota - (estimate.usage ?? 0);
}
