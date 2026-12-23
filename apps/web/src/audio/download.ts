/** Lo que se espera una descarga, en milisegundos. Con poca señal el lector tarda un buen rato. */
const PATIENCE = 60_000;

/** Falta una parte de la app y no se pudo bajar. */
export class DownloadError extends Error {}

/** No deja a nadie esperando para siempre algo que nunca va a contestar. */
export async function within<T>(work: Promise<T>, patience = PATIENCE): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new DownloadError("no contesta")), patience);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Trae un archivo de la app y lo abre con `use`. Si ya quedó guardada no hace falta internet. */
export async function download<T>(url: string, use: (response: Response) => Promise<T>) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(PATIENCE) });
    if (!response.ok) throw new DownloadError(`respuesta ${response.status}`);
    return await use(response);
  } catch (error) {
    // Sin conexión es lo primero; si se corta a mitad de camino, lo segundo.
    const network = error instanceof TypeError || error instanceof DOMException;
    throw network ? new DownloadError(String(error)) : error;
  }
}
