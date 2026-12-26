/**
 * Lo MIDI que esté conectado: teclados y pedaleras que mandan, y aparatos o programas a los que se les avisa.
 * Safari no lo deja usar: ahí no hay ninguno.
 */

const NOTE = 0x90;
const CONTROL = 0xb0;
const PROGRAM = 0xc0;
/** La mitad del recorrido: de acá para arriba, un pedal está pisado. */
const DOWN = 64;

/**
 * Lo que se apretó, escrito como si fuera una tecla: `midi 1 note 36`. `null` si es soltar, o algo que no
 * es apretar. `held` recuerda qué controles están pisados: uno que se mueve de a poco avisa muchas veces.
 */
export function pressOf(message: Uint8Array | null, held: Set<string>): string | null {
  const [status = 0, number = 0, value = 0] = message ?? [];
  const kind = status & 0xf0;
  const channel = (status & 0x0f) + 1;
  if (kind === NOTE) return value > 0 ? `midi ${channel} note ${number}` : null;
  if (kind === PROGRAM) return `midi ${channel} program ${number}`;
  if (kind !== CONTROL) return null;
  const press = `midi ${channel} control ${number}`;
  if (value < DOWN) {
    held.delete(press);
    return null;
  }
  if (held.has(press)) return null;
  held.add(press);
  return press;
}

export type MidiState =
  /** Este navegador no puede. */
  | "unable"
  /** Falta pedirle permiso a quien lo usa. */
  | "ask"
  | "asking"
  | "refused"
  | "on";

type Listener = (press: string) => void;

const nameOf = ({ name }: MIDIPort) => name || "Sin nombre";

class Midi {
  #state: MidiState =
    typeof navigator !== "undefined" && "requestMIDIAccess" in navigator ? "ask" : "unable";
  #names: readonly string[] = [];
  #outputs: readonly string[] = [];
  #access: MIDIAccess | null = null;
  readonly #held = new Set<string>();
  readonly #listeners = new Set<Listener>();
  readonly #watchers = new Set<() => void>();
  #version = 0;

  /** Cambia cuando se conecta o se va alguno. */
  get version(): number {
    return this.#version;
  }

  get state(): MidiState {
    return this.#state;
  }

  /** Los que mandan: teclados y pedaleras. */
  get names(): readonly string[] {
    return this.#names;
  }

  /** A los que se les puede mandar. */
  get outputs(): readonly string[] {
    return this.#outputs;
  }

  /** Le manda algo a ese, a una hora de la página. Si no está conectado, no pasa nada: puede volver. */
  send(to: string, message: readonly number[], at: number) {
    for (const output of this.#access?.outputs.values() ?? []) {
      if (output.state !== "connected" || nameOf(output) !== to) continue;
      try {
        output.send(message, at);
      } catch {
        // Lo desenchufaron justo. La música sigue igual.
      }
      return;
    }
  }

  /** Puede preguntarle a quien lo usa. Si ya dijo que sí, no vuelve a preguntar. */
  async connect() {
    if (this.#state !== "ask" && this.#state !== "refused") return;
    this.#set("asking");
    try {
      const access = await navigator.requestMIDIAccess();
      this.#access = access;
      // Enchufar otro, o desenchufarlo y volver a enchufarlo, no puede cortar nada.
      access.onstatechange = () => this.#attach();
      this.#attach();
    } catch {
      this.#set("refused");
    }
  }

  listen(listener: Listener) {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  watch = (watcher: () => void) => {
    this.#watchers.add(watcher);
    return () => {
      this.#watchers.delete(watcher);
    };
  };

  #attach() {
    const inputs = [...(this.#access?.inputs.values() ?? [])].filter(
      ({ state }) => state === "connected",
    );
    for (const input of inputs) {
      input.onmidimessage = ({ data }) => {
        const press = pressOf(data, this.#held);
        if (press) for (const listener of this.#listeners) listener(press);
      };
    }
    this.#names = inputs.map(nameOf);
    const outputs = [...(this.#access?.outputs.values() ?? [])];
    this.#outputs = outputs.filter(({ state }) => state === "connected").map(nameOf);
    this.#set("on");
  }

  #set(state: MidiState) {
    this.#state = state;
    this.#version++;
    for (const watcher of this.#watchers) watcher();
  }
}

export const midi = new Midi();
