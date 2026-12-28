/**
 * Lo que el navegador que lleva adentro la app de Android no puede hacer. Está en `Main.java`. También
 * guarda ella: el navegador tarda unos segundos en escribir, y quien cierra la app enseguida lo perdería.
 */
interface Shell extends Pick<Storage, "getItem" | "setItem" | "removeItem"> {
  /** Marca y modelo. */
  device(): string;
  /** Volumen, por dónde sale y si suenan los avisos, como «90 wired quiet». */
  sound(): string;
  /** Abre el menú para mandarlo por otra app. */
  share(text: string): void;
  /** Mientras hay sonido abierto, el sistema no la calla aunque se bloquee la pantalla. */
  sounding(on: boolean): void;
  /** Mientras hay un trabajo largo, el sistema lo deja seguir aunque se abra otra app. */
  working(on: boolean): void;
  /** Mientras tanto, el botón «atrás» no hace nada. */
  hold(on: boolean): void;
  /** Pregunta dónde guardar un archivo. La respuesta llega como un mensaje: «saving yes» o «saving no». */
  save(name: string): void;
  /** Le suma un pedazo, en base 64. Dice si pudo. */
  write(piece: string): boolean;
  /** Termina de guardarlo, o si algo falló lo borra. Dice si quedó. */
  saved(whole: boolean): boolean;
  /** Los nombres de los archivos que mandaron desde otra app, uno por renglón. Avisa cuando llegan otros. */
  received(): string;
  /** El próximo pedido de elegir archivos se contesta con esos, sin preguntar. */
  hand(): void;
}

/** La página que muestra el programa de la compu, `crates/wf-desk`. */
export const ON_DESK = import.meta.env.MODE === "desk";

/** `null` en cualquier otro navegador. */
export const shell = (globalThis as { shell?: Shell }).shell ?? null;
