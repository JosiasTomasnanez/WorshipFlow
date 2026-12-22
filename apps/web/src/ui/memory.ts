/** Preferencias de este equipo. Nada de lo que se guarda acá hace falta para tocar. */
export function remember(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Con el almacenamiento bloqueado se toca igual; solo hay que acomodarlo de nuevo cada vez.
  }
}

/** Puede venir de otra versión de la app: quien lo pide revisa que sirva. */
export function recall(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}
