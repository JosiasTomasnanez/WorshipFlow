import { SOUNDS, type Sound } from "../audio/protocol";
import type { Song } from "../song/demo";
import { Segments } from "../ui/segments";
import { Switch } from "../ui/switch";
import { bars } from "../ui/time";
import { type Click, COUNTS, type Pattern, patterns, samePattern, swells } from "./click";

const NAMES: Record<Sound, string> = {
  beep: "Bip",
  wood: "Madera",
  cowbell: "Cencerro",
  sticks: "Baquetas",
};

interface ClickSettingsProps {
  song: Song;
  click: Click;
  onChange: (click: Click) => void;
  loaded: boolean;
}

/** El click a gusto. Se puede cambiar tocando, y con todo parado se lo oye al elegir. */
export function ClickSettings({ song, click, onChange, loaded }: ClickSettingsProps) {
  const all = patterns(song);
  const current = all.find((one) => samePattern(one, click)) as Pattern;
  return (
    <div className="space-y-4">
      <Segments
        label="Sonido del click"
        options={SOUNDS.map((value) => ({ value, name: NAMES[value] }))}
        value={click.sound}
        onChange={(sound) => onChange({ ...click, sound })}
        className="*:px-1"
      />
      <div>
        <Segments
          label="Qué golpes marca"
          options={all.map((one) => ({
            value: one.name,
            name: one.name,
            picture: <Strokes {...one} />,
          }))}
          value={current.name}
          onChange={(name) => {
            const { every, split } = all.find((one) => one.name === name) as Pattern;
            onChange({ ...click, every, split });
          }}
          className="*:px-1"
        />
        <p role="status" className="mt-2 text-sm text-soft">
          {`${current.name}.${loaded ? "" : " Con la canción cargada, lo vas oyendo al elegir."}`}
        </p>
      </div>
      <Switch
        label="Marcar el primer golpe"
        on={click.accent}
        onChange={(accent) => onChange({ ...click, accent })}
      />
      <div>
        <h4 className="mb-2 font-semibold">Antes de entrar, cuenta</h4>
        <Segments
          label="Compases de cuenta"
          options={COUNTS.map((count) => ({
            value: String(count),
            name: count === 0 ? "Nada" : bars(count),
          }))}
          value={String(click.count)}
          onChange={(count) => onChange({ ...click, count: Number(count) })}
        />
        <div className="mt-3">
          <Switch
            label="La banda entra de a poco"
            detail="Al empezar por el medio de la canción, mientras cuenta ya se oye el compás de antes, cada vez más fuerte."
            on={swells(click)}
            disabled={click.count === 0}
            onChange={(swell) => onChange({ ...click, swell })}
          />
        </div>
      </div>
    </div>
  );
}

/** Cómo va el click, dibujado: llenos los que suenan, chicos los del medio y huecos los que se saltea. */
function Strokes({ every, split }: Pattern) {
  // Los que van de a tres se entienden viendo los tres; si no, alcanza con uno.
  const beats = every > 1 ? every : 1;
  return (
    <span aria-hidden className="flex h-5 items-center justify-center gap-1">
      {Array.from({ length: beats * split }, (_, stroke) => {
        const beat = stroke % split === 0;
        const silent = beat && (stroke / split) % every !== 0;
        return (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: el dibujo no cambia.
            key={stroke}
            className={`rounded-full ${beat ? "size-2.5" : "size-1.5"} ${silent ? "inset-ring-[1.5px] inset-ring-current opacity-60" : "bg-current"}`}
          />
        );
      })}
    </span>
  );
}
