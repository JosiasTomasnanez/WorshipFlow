/** El micrófono, mientras se graba. */
import workletUrl from "./mic.worklet?worker&url";

export type MicProblem =
  /** No le dieron permiso. */
  | "refused"
  | "missing"
  /** Lo tiene otra app, o se desenchufó. */
  | "busy"
  /** Este navegador no puede. */
  | "unable";

const PROBLEMS: Record<string, MicProblem> = {
  NotAllowedError: "refused",
  SecurityError: "refused",
  NotFoundError: "missing",
  OverconstrainedError: "missing",
  NotReadableError: "busy",
  AbortError: "busy",
};

export class MicError extends Error {
  readonly problem: MicProblem;

  constructor(problem: MicProblem) {
    super(`micrófono: ${problem}`);
    this.problem = problem;
  }
}

export interface Mic {
  sampleRate: number;
  close(): void;
}

interface Listening {
  /** Tal como suena, sin sacarle el ruido: para oír un instrumento y no una voz. */
  natural?: boolean;
  onSound(samples: Float32Array): void;
  /** Dejó de andar: lo desenchufaron, o el sistema se lo dio a otra app. */
  onLost(): void;
}

/** Hay que llamarla desde el toque en un botón. En un iPhone, antes hay que avisarle al sistema que se va a grabar. */
export async function openMic({ onSound, onLost, natural = false }: Listening): Promise<Mic> {
  if (!navigator.mediaDevices?.getUserMedia) throw new MicError("unable");
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = "play-and-record";
  const context = new AudioContext();
  let stream: MediaStream | undefined;
  const close = () => {
    for (const track of stream?.getTracks() ?? []) {
      track.onended = null;
      track.stop();
    }
    if (context.state !== "closed") void context.close();
    if (session) session.type = "playback";
  };
  try {
    void context.resume();
    // Lo que emparejan las llamadas le cambia la voz: solo se le saca el ruido.
    const wanted = { echoCancellation: false, autoGainControl: false, noiseSuppression: !natural };
    stream = await navigator.mediaDevices.getUserMedia({ audio: { ...wanted, channelCount: 1 } });
    await context.audioWorklet.addModule(workletUrl);
    const ear = new AudioWorkletNode(context, "mic", {
      channelCount: 1,
      channelCountMode: "explicit",
    });
    ear.port.onmessage = ({ data }: MessageEvent<Float32Array>) => onSound(data);
    new MediaStreamAudioSourceNode(context, { mediaStream: stream }).connect(ear);
    // No suena nada: hay navegadores que solo atienden a lo que termina en la salida.
    ear.connect(context.destination);
    for (const track of stream.getTracks()) track.onended = onLost;
    return { sampleRate: context.sampleRate, close };
  } catch (error) {
    close();
    throw new MicError(PROBLEMS[(error as Error).name] ?? "busy");
  }
}
