/** Los teclados y las pedaleras MIDI que estén enchufados. Safari no los deja usar: ahí no hay ninguno. */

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

class Midi {
  #state: MidiState =
    typeof navigator !== "undefined" && "requestMIDIAccess" in navigator ? "ask" : "unable";
  #names: readonly string[] = [];
  #access: MIDIAccess | null = null;
  readonly #held = new Set<string>();
  readonly #listeners = new Set<Listener>();
  readonly #watchers = new Set<() => void>();

  get state(): MidiState {
    return this.#state;
  }

  /** Los que están enchufados. */
  get names(): readonly string[] {
    return this.#names;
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
    this.#names = inputs.map(({ name }) => name || "Sin nombre");
    this.#set("on");
  }

  #set(state: MidiState) {
    this.#state = state;
    for (const watcher of this.#watchers) watcher();
  }
}

export const midi = new Midi();
