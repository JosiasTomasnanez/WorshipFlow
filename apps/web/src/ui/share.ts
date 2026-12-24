import { shell } from "./shell";

/**
 * Manda un texto por la app que elija la persona. Donde no hay ese menú lo copia, y si tampoco se puede
 * contesta `manual`: hay que mostrarlo para que lo copien a mano.
 */
export async function shareText(text: string): Promise<"sent" | "copied" | "manual"> {
  try {
    if (shell) shell.share(text);
    else if (navigator.share) await navigator.share({ text });
    else {
      await navigator.clipboard.writeText(text);
      return "copied";
    }
    return "sent";
  } catch (error) {
    // Si la persona cerró el menú no hace falta decir nada.
    return (error as DOMException).name === "AbortError" ? "sent" : "manual";
  }
}
