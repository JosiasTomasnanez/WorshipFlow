import { type Notation, spell } from "../song/chords";
import type { Song } from "../song/demo";
import { keysOf, tonic } from "../song/key";
import { TouchButton } from "../ui/touch-button";
import { Free } from "./controls";
import type { View } from "./look";
import type { Channel, Mix } from "./mix";
import { ChannelStrip } from "./mixer";
import type { PadPlan } from "./pad-plan";
import { PadSoundButton } from "./pad-sound";
import type { Stage } from "./stage";

interface PadsProps {
  song: Song;
  view: View;
  stage: Stage | null;
  notation: Notation;
  mix: Mix;
  onMix: (mix: Mix) => void;
  plan: PadPlan;
  onPlan: (plan: PadPlan) => void;
}

/** Un colchón en cualquier tono, para una oración o entre canciones. Sigue hasta que se lo apague. */
export function Pads(props: PadsProps) {
  const { song, view, stage, notation, mix, onMix, plan, onPlan } = props;
  const home = tonic(song.key);
  const channel = mix.groups.find((group) => group.id === "pad") as Channel;
  return (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_minmax(6.75rem,1fr)] gap-2 overflow-y-auto overscroll-contain p-2.5 scrollbar-none flat:gap-1.5 flat:p-2 tight:p-2 desk:gap-4 desk:p-4">
      <div className="col-span-2 flex min-w-0 gap-2 flat:col-span-1 flat:gap-1.5 tight:gap-1.5">
        <Free
          wide
          song={song}
          view={view}
          stage={stage}
          className="min-h-13 min-w-0 flex-1 flat:min-h-11 flat:text-[0.9375rem]! tight:min-h-11 tall:hidden desk:hidden"
        />
        <PadSoundButton
          plan={plan}
          onChange={onPlan}
          className="min-h-13 shrink-0 flat:min-h-11 flat:text-[0.9375rem] tight:min-h-11 tall:min-h-12 desk:min-h-14 desk:px-5 desk:text-lg"
        />
      </div>
      <div className="grid min-h-0 min-w-0 auto-rows-fr grid-cols-3 gap-2 half:grid-cols-6 flat:grid-cols-6 flat:gap-1.5 tight:gap-1.5 desk:grid-cols-6 desk:gap-3">
        {keysOf(false).map((name, note) => {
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
      {/* Acostado va de arriba abajo: con menos alto, sus botones quedarían muy finitos para el dedo. */}
      <div className="strip-box w-16 max-[400px]:w-18 flat:col-start-2 flat:row-span-2 flat:row-start-1 desk:w-24">
        <ChannelStrip channel={channel} stage={stage} mix={mix} onChange={onMix} />
      </div>
    </div>
  );
}
