import type { Making } from "../song/workshop";

/** Cómo va la versión que se está preparando. Si ya se puede tocar, nada. */
export function makingText(making: Making | null): string | null {
  switch (making?.step) {
    case "waiting":
      return "Por preparar";
    case "making":
      return `Preparando ${Math.floor(making.done * 100)} %`;
    case "failed":
      return "No se pudo preparar";
    default:
      return null;
  }
}
