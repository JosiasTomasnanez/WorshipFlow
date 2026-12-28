import type { Song } from "../song/demo";
import { Segments } from "../ui/segments";
import { Switch } from "../ui/switch";
import type { Click } from "./click";
import { type Channel, change, isGuided, type Mix, type Voice, withVoice } from "./mix";

const WHO: { value: Voice; name: string }[] = [
  { value: "song", name: "La de la canción" },
  { value: "app", name: "La de la app" },
];

const HOW: Record<Voice, string> = {
  app: "Si saltan o repiten, anuncia la que viene de verdad.",
  song: "Habla la voz que trae la canción. Si saltan, repiten o cambian el orden, en ese momento anuncia la de la app, para que no diga otra cosa.",
};

interface VoiceSettingsProps {
  song: Song;
  mix: Mix;
  onMix: (mix: Mix) => void;
  click: Click;
  onClick: (click: Click) => void;
  /** La app no pudo traer su voz. */
  missing: boolean;
}

/** La voz que anuncia las partes: si se la oye, y cuál. Es la misma perilla que «Guía» en la mezcla. */
export function VoiceSettings(props: VoiceSettingsProps) {
  const { song, mix, onMix, click, onClick, missing } = props;
  const { muted, level } = mix.groups.find(({ id }) => id === "guide") as Channel;
  const on = !muted && level > 0;
  return (
    <>
      <Switch
        label="Anuncia la parte que viene"
        on={on}
        onChange={(on) =>
          onMix(change(mix, "guide", { muted: !on, ...(on && level === 0 && { level: 1 }) }))
        }
      />
      {isGuided(song) && (
        <Segments
          label="Qué voz anuncia"
          options={WHO}
          value={mix.voice}
          onChange={(voice) => onMix(withVoice(mix, song, voice))}
          className="mt-2 mb-3"
        />
      )}
      <Switch
        label="Cuenta hasta entrar"
        detail={click.spoken ? "«Coro, dos, tres, cuatro»" : "Dice solo «Coro», un compás antes"}
        on={click.spoken}
        disabled={!on}
        onChange={(spoken) => onClick({ ...click, spoken })}
      />
      {missing ? (
        <p data-tone="careful" role="alert" className="mt-1 text-sm text-bright text-pretty">
          No se pudo traer la voz de la app. Con internet, salí de la canción y volvé a entrar.
        </p>
      ) : (
        <p className="mt-1 text-sm text-soft text-pretty">
          {`${HOW[mix.voice]} En cada parte se puede elegir otra cosa, al armar el orden. Sale por donde sale el click. Se puede grabar con la voz de ustedes: está en el inicio, en «Voz guía».`}
        </p>
      )}
    </>
  );
}
