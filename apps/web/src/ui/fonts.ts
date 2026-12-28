/**
 * Llama a `refit` cuando llega una tipografía que todavía faltaba, porque ocupa otro lugar. Si ya están
 * todas no hace nada: volver a medir cuesta, y en un celu lento se nota.
 */
export function onLateFonts(refit: () => void) {
  const { fonts } = document;
  if (fonts.status === "loading") void fonts.ready.then(refit);
}
