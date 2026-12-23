/**
 * Lo que el navegador que lleva adentro la app de Android no puede hacer. Está en `Main.java`. También
 * guarda ella: el navegador tarda unos segundos en escribir, y quien cierra la app enseguida lo perdería.
 */
interface Shell extends Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  /** Marca y modelo. */
  device(): string;
  /** Abre el menú para mandarlo por otra app. */
  share(text: string): void;
  /** Mientras hay sonido abierto, el sistema no la calla aunque se bloquee la pantalla. */
  sounding(on: boolean): void;
  /** Mientras tanto, el botón «atrás» no hace nada. */
  hold(on: boolean): void;
}

/** `null` en cualquier otro navegador. */
export const shell = (globalThis as { shell?: Shell }).shell ?? null;
