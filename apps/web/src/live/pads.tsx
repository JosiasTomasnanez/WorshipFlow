import { tonic } from "../audio/pad";
import { type Notation, spell } from "../song/chords";
import { TouchButton } from "../ui/touch-button";
import type { View } from "./look";
import type { Channel, Mix } from "./mix";
import { ChannelStrip } from "./mixer";
import type { Stage } from "./stage";

/** Como se los nombra en la iglesia, desde Do. */
export const NOTES = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

interface PadsProps {
  songKey: string;
  view: View;
  stage: Stage | null;
  notation: Notation;
  mix: Mix;
  onMix: (mix: Mix) => void;
}

/** Un colchón en cualquier tono, para una oración o entre canciones. Sigue hasta que se lo apague. */
export function Pads({ songKey, view, stage, notation, mix, onMix }: PadsProps) {
  const home = tonic(songKey);
  const channel = mix.groups.find((group) => group.id === "pad") as Channel;
  return (
    <div className="flex min-h-0 flex-1 gap-2 overflow-y-auto overscroll-contain p-2.5 scrollbar-none *:min-h-27 flat:p-2 tight:p-2 desk:gap-4 desk:p-4">
      <div className="grid min-w-0 flex-1 auto-rows-fr grid-cols-3 gap-2 half:grid-cols-6 flat:grid-cols-6 flat:gap-1.5 tight:gap-1.5 desk:grid-cols-6 desk:gap-3">
        {NOTES.map((name, note) => {
          const on = view.pad === note;
          return (
            <TouchButton
              key={name}
              means={`${name} ${on}`}
              disabled={!stage}
              aria-label={`Pad en ${spell(name, notation)}`}
              aria-pressed={on}
              onPress={() => stage?.togglePad(note)}
              className="key flex min-h-0 flex-col items-center justify-center gap-1 rounded-xl text-[1.625rem] leading-none font-semibold tracking-tight transition-[filter,scale] active:scale-[0.97] active:brightness-125 disabled:opacity-40 aria-pressed:key-lit flat:text-xl tight:text-xl desk:rounded-2xl desk:text-4xl"
            >
              {spell(name, notation)}
              {note === home && (
                <span
                  className={`text-[0.6875rem] leading-none font-medium tracking-normal desk:text-sm ${on ? "" : "text-bright"}`}
                >
                  la canción
                </span>
              )}
            </TouchButton>
          );
        })}
      </div>
      <div className="strip-box w-16 shrink-0 max-[400px]:w-18 desk:w-24">
        <ChannelStrip channel={channel} stage={stage} mix={mix} onChange={onMix} />
      </div>
    </div>
  );
}
