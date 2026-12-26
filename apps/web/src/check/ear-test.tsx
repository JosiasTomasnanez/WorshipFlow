import { useEffect, useState } from "react";
import { LEFT, RIGHT, STEREO } from "../audio/deck";
import type { Player } from "../audio/player";
import { Button } from "../ui/button";
import type { Ears } from "./measure";
import { playChorus, song } from "./use-check";
import { compareSides, type Side } from "./verdict";

const ANSWERS: readonly [Side, string][] = [
  ["left", "Izquierda"],
  ["right", "Derecha"],
  ["both", "Los dos lados"],
  ["none", "No se escucha"],
];

/** Suena un instrumento de cada lado y se pregunta por dónde salió. */
export function EarTest({ player, onDone }: { player: Player; onDone: (ears: Ears) => void }) {
  const [first, setFirst] = useState<Side | null>(null);
  const click = song.stems.findIndex((stem) => stem.id === "click");
  const piano = song.stems.findIndex((stem) => stem.id === "piano");
  const playing = first === null ? click : piano;

  useEffect(() => {
    playChorus(player);
    return () => {
      player.stop(0.3, true);
      for (const stem of song.stems.keys()) player.setStem(stem, 1, STEREO);
    };
  }, [player]);

  useEffect(() => {
    for (const stem of song.stems.keys()) {
      player.setStem(stem, stem === playing ? 1 : 0, playing === click ? LEFT : RIGHT);
    }
  }, [player, playing, click]);

  return (
    <section aria-live="polite">
      <h2 className="text-2xl font-bold">
        {first === null ? "¿Por dónde se escucha el click?" : "¿Y el piano?"}
      </h2>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {ANSWERS.map(([answer, label]) => (
          <Button
            key={answer}
            onClick={() =>
              first === null ? setFirst(answer) : onDone(compareSides(first, answer))
            }
          >
            {label}
          </Button>
        ))}
      </div>
    </section>
  );
}
