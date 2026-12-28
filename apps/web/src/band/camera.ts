/** Leer con la cámara el código que muestra el equipo que dirige. Todo pasa en este equipo: no se guarda ni sale nada. */

/** `denied`: no la dejaron usar. `missing`: no tiene. `failed`: la está usando otra app, o no anda. */
export type CameraProblem = "denied" | "missing" | "failed";

export class CameraError extends Error {
  readonly problem: CameraProblem;

  constructor(problem: CameraProblem) {
    super(`cámara: ${problem}`);
    this.problem = problem;
  }
}

/** Cada cuánto se busca el código en lo que se ve, en milisegundos. */
const EVERY = 120;
/** El lado más corto de lo que se mira, en puntos. Con más tarda, y no encuentra nada que así se le escape. */
const SIDE = 540;

/** Si el equipo tiene una. Lo sabe sin pedir permiso. */
export async function hasCamera(): Promise<boolean> {
  const devices = await navigator.mediaDevices?.enumerateDevices?.().catch(() => []);
  return devices?.some(({ kind }) => kind === "videoinput") ?? false;
}

async function open(): Promise<MediaStream> {
  const { mediaDevices } = navigator;
  if (!mediaDevices?.getUserMedia) throw new CameraError("missing");
  try {
    return await mediaDevices.getUserMedia({
      video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
    });
  } catch (error) {
    const { name } = error as DOMException;
    if (name === "NotAllowedError") throw new CameraError("denied");
    throw new CameraError(name === "NotFoundError" ? "missing" : "failed");
  }
}

/** Muestra la cámara en `video`, y avisa cada código que ve. Sigue hasta que `signal` lo frena. */
export async function scan(
  video: HTMLVideoElement,
  signal: AbortSignal,
  onText: (text: string) => void,
): Promise<void> {
  // Mientras dan el permiso, se la va trayendo.
  const reading = import("qr/decode.js");
  const stream = await open();
  const stop = () => {
    for (const track of stream.getTracks()) track.stop();
    video.srcObject = null;
  };
  if (signal.aborted) return stop();
  signal.addEventListener("abort", stop);
  video.srcObject = stream;
  await video.play().catch(() => {
    // La cerraron antes de que llegara la primera imagen.
  });
  const { decodeQR } = await reading;
  const canvas = document.createElement("canvas");
  const paper = canvas.getContext("2d", { willReadFrequently: true });
  while (!signal.aborted) {
    const { videoWidth, videoHeight } = video;
    if (paper && videoWidth > 0) {
      const scale = Math.min(1, SIDE / Math.min(videoWidth, videoHeight));
      canvas.width = Math.round(videoWidth * scale);
      canvas.height = Math.round(videoHeight * scale);
      paper.drawImage(video, 0, 0, canvas.width, canvas.height);
      const text = read(decodeQR, paper.getImageData(0, 0, canvas.width, canvas.height));
      if (text) onText(text);
    }
    await new Promise((done) => setTimeout(done, EVERY));
  }
}

type Decode = (image: { data: Uint8ClampedArray; width: number; height: number }) => string;

/** `null` si ahí no hay ninguno, que es casi siempre. */
export function read(decode: Decode, { data, width, height }: ImageData): string | null {
  try {
    return decode({ data, width, height });
  } catch {
    return null;
  }
}
