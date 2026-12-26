import { isApple } from "./device";
import { shell } from "./shell";

/** `sent`: lo está bajando el navegador, o ya eligieron a dónde mandarlo. `left`: cerraron sin elegir. */
export type Saved = "sent" | "left" | "failed";

/** Cuánto se le pasa a la app de Android por vez. Es múltiplo de tres: así cada pedazo se escribe entero. */
const PIECE = 3 << 18;
/** Un navegador puede tardar en empezar a leerlo. */
const KEEP = 10 * 60_000;

/** Le da un archivo a la persona, para que lo guarde o lo mande. Tiene que ser apenas toca un botón. */
export async function saveFile(file: File, onProgress: (part: number) => void): Promise<Saved> {
  if (shell) return throughShell(file, onProgress);
  // En un iPhone la app instalada no tiene descargas: el menú de compartir lo guarda en Archivos o lo manda.
  const agent = isApple(navigator.userAgent, navigator.maxTouchPoints);
  if (agent && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return "sent";
    } catch (error) {
      if ((error as DOMException).name === "AbortError") return "left";
      // No lo quiso compartir: se prueba bajándolo.
    }
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), KEEP);
  return "sent";
}

const asBase64 = (piece: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const address = reader.result as string;
      resolve(address.slice(address.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(piece);
  });

/** Contesta cuando ya eligieron dónde va, o si se arrepintieron. */
const chosenPlace = (name: string) =>
  new Promise<boolean>((resolve) => {
    const hear = ({ data }: MessageEvent) => {
      if (data !== "saving yes" && data !== "saving no") return;
      removeEventListener("message", hear);
      resolve(data === "saving yes");
    };
    addEventListener("message", hear);
    shell?.save(name);
  });

/** El navegador que lleva adentro la app no sabe guardar archivos. */
async function throughShell(file: File, onProgress: (part: number) => void): Promise<Saved> {
  if (!shell || !(await chosenPlace(file.name))) return "left";
  try {
    for (let at = 0; at < file.size; at += PIECE) {
      if (!shell.write(await asBase64(file.slice(at, at + PIECE))))
        throw new Error("no se escribió");
      onProgress(Math.min(1, (at + PIECE) / file.size));
    }
    return shell.saved(true) ? "sent" : "failed";
  } catch {
    shell.saved(false);
    return "failed";
  }
}
