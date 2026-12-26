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

/**
 * Trae un archivo de la app y lo abre con `use`. Si ya quedó guardada no hace falta internet. Con `alive` se avisa que
 * sigue llegando: un archivo pesado puede tardar más de lo que se espera a uno que no contesta.
 */
export async function download<T>(
  url: string,
  use: (response: Response, alive: () => void) => Promise<T>,
) {
  const given = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => given.abort(), PATIENCE);
  };
  alive();
  try {
    const response = await fetch(url, { signal: given.signal });
    if (!response.ok) throw new DownloadError(`respuesta ${response.status}`);
    return await use(response, alive);
  } catch (error) {
    // Sin conexión es lo primero; si se corta a mitad de camino, lo segundo.
    const network = error instanceof TypeError || error instanceof DOMException;
    throw network ? new DownloadError(String(error)) : error;
  } finally {
    clearTimeout(timer);
  }
}

/** Uno entero, para tenerlo en la memoria. */
export const downloadWhole = (url: string) =>
  download(url, async (response, alive) => {
    const pieces: Uint8Array<ArrayBuffer>[] = [];
    const reader = response.body?.getReader();
    for (;;) {
      const { done, value } = (await reader?.read()) ?? { done: true, value: undefined };
      if (done) break;
      pieces.push(value);
      alive();
    }
    return new Uint8Array(await new Blob(pieces).arrayBuffer());
  });
