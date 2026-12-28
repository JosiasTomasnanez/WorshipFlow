import type { Route } from "./protocol";

/** Un acorde de a una nota, fácil de reconocer entre otros ruidos. */
const NOTES = [293.66, 369.99, 440, 587.33];
/** Lo que hay entre una y otra, y lo que tarda en apagarse la última, en segundos. */
const STEP = 0.22;
const FADE = 0.9;

/** Lo toca por esos canales y por ningún otro, y avisa cuando termina. Devuelve cómo callarlo. */
export function pluck(context: AudioContext, route: Route, onEnd: () => void): () => void {
  const outputs = new ChannelMergerNode(context, {
    numberOfInputs: context.destination.channelCount,
  });
  outputs.connect(context.destination);
  const start = context.currentTime + 0.05;
  NOTES.forEach((frequency, index) => {
    const at = start + index * STEP;
    const note = new OscillatorNode(context, { type: "triangle", frequency });
    const volume = new GainNode(context, { gain: 0 });
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.5, at + 0.008);
    volume.gain.exponentialRampToValueAtTime(0.001, at + FADE);
    note.connect(volume);
    for (const channel of new Set([route.left, route.right])) volume.connect(outputs, 0, channel);
    note.start(at);
    note.stop(at + FADE);
    if (index === NOTES.length - 1) note.onended = onEnd;
  });
  return () => outputs.disconnect();
}
