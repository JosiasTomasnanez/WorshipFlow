/** Las indicaciones de siempre. Las dice también la voz guía: tienen que estar en `scripts/voice-words.mjs`. */
import { plainName } from "../voice/names";

export const HINTS = [
  ...["Suave", "Fuerte", "Va subiendo"],
  ...["Todos", "Solo voces", "Solo piano"],
  ...["Solo batería", "Entra la batería", "Sale la batería"],
  ...["Entra la banda", "Corte al final", "Última vez"],
];

/** Con qué palabra la dice la voz, si la sabe. Las que escribe cada uno se leen, pero no se dicen. */
export function hintAs(hint: string | undefined, has: (word: string) => boolean): string | null {
  const word = hint && plainName(hint.trim());
  return word && HINTS.some((one) => plainName(one) === word) && has(word) ? word : null;
}
