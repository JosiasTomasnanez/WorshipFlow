import { shell } from "./shell";

const place = () => shell ?? localStorage;

/** Guarda algo en este equipo. Dice si pudo: puede estar lleno, o bloqueado por el navegador. */
export function remember(key: string, value: unknown): boolean {
  try {
    if (value === null) place().removeItem(key);
    else place().setItem(key, JSON.stringify(value));
    return true;
  } catch {
    // Se toca igual; solo hay que acomodarlo de nuevo cada vez.
    return false;
  }
}

/** Puede venir de otra versión de la app: quien lo pide revisa que sirva. */
export function recall(key: string): unknown {
  try {
    return JSON.parse(place().getItem(key) ?? "null");
  } catch {
    return null;
  }
}
