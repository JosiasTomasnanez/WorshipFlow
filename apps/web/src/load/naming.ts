import { Team } from "../audio/team";
import type { Heard, HeardGuide } from "../song/heard";
import type { Recording } from "../song/recording";
import type { Spoken } from "../song/suggest";
import { Sum } from "./sum";

/** Las dos veces que se la escucha da lo mismo, salvo por el redondeo. */
const SAME = 0.05;

/** De cada anuncio, solo lo primero que dice: la cuenta que lo sigue no ayuda a saber qué parte es. */
export const firstWords = (spoken: readonly Spoken[], guide: HeardGuide | null) =>
  spoken.map(({ said }) =>
    said.map(({ start, end }): [number, number] => {
      const first = guide?.phrases.find((phrase) => Math.abs(phrase.start - start) < SAME);
      return [start, Math.min(end, first?.end ?? end)];
    }),
  );

/** Qué parte nombra cada cosa que dice la voz guía. `null`, si no se entendió. Vacío, si no es una parte. */
export type Names = readonly (string | null)[];

/** Escucha qué parte nombra la voz guía cada vez. `voice` es la voz más chica, como la deja `keep`. */
export async function hearNames(
  team: Team,
  recording: Recording,
  guide: HeardGuide | null,
  voice: Float32Array,
  onProgress?: (part: number) => void,
): Promise<Names> {
  const { partsSource, spoken, sampleRate: rate } = recording;
  if (partsSource !== "voice") return [];
  onProgress?.(0);
  const said = firstWords(spoken, guide);
  return team.run((media) =>
    media.ask<Names>({ type: "names", rate, said, voice }, [], onProgress),
  );
}

/** Lo mismo, para una que ya estaba cargada. */
export async function hearSaved(
  recording: Recording,
  { signal, onProgress }: { signal: AbortSignal; onProgress(part: number): void },
): Promise<Names> {
  const { tracks, sampleRate: rate } = recording;
  const team = new Team(signal);
  try {
    const voice = new Sum();
    const guides = tracks.filter(({ kind }) => kind === "guide");
    await team.each(guides, async (media, { file }) => {
      voice.add(await media.ask<Float32Array>({ type: "small", file, guides: true }));
    });
    // Sin una pista de click, puede venir junto con la voz.
    const together = !tracks.some(({ kind }) => kind === "click");
    const nothing = new Float32Array();
    const lists = together ? [voice.total] : [nothing, voice.total];
    const { guide } = await team.run((media) =>
      media.ask<Heard>({ type: "listen", rate, together, lists }),
    );
    return await hearNames(team, recording, guide, voice.total, onProgress);
  } finally {
    team.stop();
  }
}
