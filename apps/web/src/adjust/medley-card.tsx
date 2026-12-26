import { Combine } from "lucide-react";
import type { Medley } from "../song/medley";
import type { Recording } from "../song/recording";
import { useAllSongs } from "../song/use-saved";
import { Card, Hint } from "./card";

interface MedleyCardProps {
  recording: Recording;
  medley: Medley;
  /** El repertorio desde el que se vino. */
  from: string;
}

/** Una canción hecha con partes de otras: cuáles son, y por dónde se la cambia. */
export function MedleyCard({ recording: { id }, medley: { songs }, from }: MedleyCardProps) {
  const known = useAllSongs();
  const here = new Map(known?.map((song) => [song.id, song]));
  const gone = known ? songs.filter((song) => !here.has(song.id)) : [];
  return (
    <Card title="Medley">
      <ul className="grid gap-1.5">
        {songs.map((song) => (
          <li key={song.id} className="leading-snug font-semibold wrap-anywhere">
            {here.get(song.id)?.title ?? song.title}
          </li>
        ))}
      </ul>
      <Hint>
        {gone.length > 0
          ? "Se toca igual, pero para cambiarlo tienen que estar sus canciones en este equipo."
          : "Ya es una canción aparte: lo que les cambies a ellas acá no se nota hasta que vuelvas a armarlo."}
      </Hint>
      {gone.length === 0 && (
        <a
          href={`#medley/${id}${from && `/${from}`}`}
          className="key flex min-h-14 items-center justify-center gap-3 rounded-2xl px-5 py-3 text-lg leading-tight font-semibold tracking-tight transition active:scale-[0.98]"
        >
          <Combine aria-hidden className="size-6 shrink-0" />
          Cambiar las partes del medley
        </a>
      )}
    </Card>
  );
}
