import { useEffect, useState } from "react";
import { LEFT, RIGHT, STEREO } from "../audio/deck";
import type { Player } from "../audio/player";
import { Button } from "../ui/button";
import type { Ears } from "./measure";
import { song } from "./use-check";

type Answer = "left" | "right" | "both" | "none";

const ANSWERS: readonly [Answer, string][] = [
  ["left", "Izquierda"],
  ["right", "Derecha"],
  ["both", "Los dos lados"],
  ["none", "No se escucha"],
];

export function conclude(first: Answer, second: Answer): Ears {
  if (first === "none" || second === "none") return "silent";
  if (first === "left" && second === "right") return "separate";
  if (first === "right" && second === "left") return "swapped";
  return "mixed";
}

/** Suena un instrumento de cada lado y se pregunta por dónde salió. */
export function EarTest({ player, onDone }: { player: Player; onDone: (ears: Ears) => void }) {
  const [first, setFirst] = useState<Answer | null>(null);
  const click = song.stems.findIndex((stem) => stem.id === "click");
  const piano = song.stems.findIndex((stem) => stem.id === "piano");
  const playing = first === null ? click : piano;

  useEffect(() => {
    for (const stem of song.stems.keys()) {
      player.setStem(stem, stem === playing ? 1 : 0, playing === click ? LEFT : RIGHT);
    }
    if (player.status().phase === "stopped") {
      player.repeat(2);
      player.jump(song.sections[2]?.start ?? 0, "now");
      player.play();
    }
  }, [player, playing, click]);

  useEffect(
    () => () => {
      player.stop(0.3, true);
      for (const stem of song.stems.keys()) player.setStem(stem, 1, STEREO);
    },
    [player],
  );

  return (
    <section aria-live="polite">
      <h2 className="text-2xl font-bold">
        {first === null ? "¿Por dónde se escucha el click?" : "¿Y el piano?"}
      </h2>
      <div className="mt-4 grid grid-cols-2 gap-3">
        {ANSWERS.map(([answer, label]) => (
          <Button
            key={answer}
            onClick={() => (first === null ? setFirst(answer) : onDone(conclude(first, answer)))}
          >
            {label}
          </Button>
        ))}
      </div>
    </section>
  );
}
