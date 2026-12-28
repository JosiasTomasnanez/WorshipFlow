import { Mic, Moon, SlidersVertical } from "lucide-react";
import type { ReactNode } from "react";
import { TELLINGS, type Telling } from "../audio/protocol";
import type { Song } from "../song/demo";
import { tonic } from "../song/key";
import { LEVELS, type Scene } from "../song/scene";
import { Name } from "../ui/name";
import { Segments } from "../ui/segments";
import { bars as countBars } from "../ui/time";
import { freshMix, isGuide } from "./mix";
import { Nudge } from "./nudge";

/** Un renglón: una familia entera, o una sola pista. */
interface Row {
  id: string;
  name: string;
  tracks: readonly string[];
}

/** Lo que puede cambiar solo. El click, la voz guía y la grabación original no son de la banda. */
export function rowsOf(song: Song, each: boolean): readonly Row[] {
  const { groups, tracks } = freshMix(song);
  const idOf = (stem: number) => song.stems[stem]?.id ?? "";
  const guides = new Set(groups.filter(({ id }) => isGuide(id)).flatMap(({ stems }) => stems));
  return (each ? tracks : groups)
    .filter(({ stems, original }) => stems.some((stem) => !guides.has(stem)) && !original)
    .map(({ id, name, stems }) => ({ id, name, tracks: stems.map(idOf) }));
}

/** Cuánto se oye, si es lo mismo para todas las de la familia. */
export function levelOf({ tracks }: Row, scene: Scene): number | null {
  const [first = 1, ...rest] = tracks.map((id) => scene.tracks?.[id] ?? 1);
  return rest.every((gain) => gain === first) ? first : null;
}

const PADS = [
  { value: "off", name: "No" },
  { value: "same", name: "Igual" },
  { value: "on", name: "Sí" },
] as const;

const GUIDES = [
  { value: "nothing", name: "Nada" },
  { value: "name", name: "Nombra" },
  { value: "same", name: "Igual" },
  { value: "count", name: "Cuenta" },
] as const;

const GUIDE_WORDS: Record<Telling, string> = {
  count: "la voz cuenta",
  name: "la voz solo la nombra",
  nothing: "sin voz guía",
};

/** En cuántos compases se puede llegar. */
const GLIDES = [1, 2, 4, 8];

interface ScenePanelProps {
  song: Song;
  scene: Scene;
  /** Cuántos compases dura la parte. */
  bars: number;
  each: boolean;
  onEach: (each: boolean) => void;
  onChange: (scene: Scene) => void;
}

/** Qué cambia solo al llegar a una parte. «Igual» es como esté la mezcla ese día. */
export function ScenePanel({ song, scene, bars, each, onEach, onChange }: ScenePanelProps) {
  const rows = rowsOf(song, each);
  const divides = rowsOf(song, true).length > rowsOf(song, false).length;
  const pad = scene.pad === undefined ? "same" : scene.pad ? "on" : "off";
  // Pudo quedar de cuando la parte era más larga.
  const from = Math.min(scene.from ?? 0, bars - 1);
  const starts = (bar: number) => () => onChange({ ...scene, from: bar });
  return (
    <div className="flex flex-col gap-2 desk:gap-2.5">
      {divides && (
        <Segments
          label="Qué se ve"
          options={[
            { value: "groups", name: "Grupos" },
            { value: "tracks", name: "De a uno" },
          ]}
          value={each ? "tracks" : "groups"}
          onChange={(value) => onEach(value === "tracks")}
          className="mb-1"
        />
      )}
      <ul className="contents">
        {rows.map((row) => {
          const level = levelOf(row, scene);
          return (
            <Line key={row.id} name={row.name} mixed={level === null}>
              <Segments
                label={level === null ? `${row.name}: cada pista distinta` : row.name}
                options={LEVELS.map(({ value, name }) => ({ value: String(value), name }))}
                value={String(level)}
                onChange={(value) =>
                  onChange({
                    ...scene,
                    tracks: {
                      ...scene.tracks,
                      ...Object.fromEntries(row.tracks.map((id) => [id, Number(value)])),
                    },
                  })
                }
                className={CHOICES}
              />
            </Line>
          );
        })}
        <Line name="Voz guía" picture={<Mic aria-hidden className="size-4 shrink-0 text-soft" />}>
          <Segments
            label="Voz guía"
            options={GUIDES}
            value={scene.guide ?? "same"}
            onChange={(value) => {
              const { guide: _, ...rest } = scene;
              const guide = TELLINGS.find((telling) => telling === value);
              onChange(guide ? { ...rest, guide } : rest);
            }}
            className={CHOICES}
          />
        </Line>
        {tonic(song.key) !== null && (
          <Line name="Pad" picture={<Moon aria-hidden className="size-4 shrink-0 text-soft" />}>
            <Segments
              label="Pad"
              options={PADS}
              value={pad}
              onChange={(value) => {
                const { pad: _, ...rest } = scene;
                onChange(value === "same" ? rest : { ...rest, pad: value === "on" });
              }}
              className={CHOICES}
            />
          </Line>
        )}
      </ul>
      <div className="mt-1.5 flex flex-col gap-2 border-t border-line pt-3.5 desk:gap-2.5">
        <Nudge
          value={from === 0 ? "Al empezar" : `En el compás ${from + 1}`}
          less={{ name: "Un compás antes", onClick: from > 0 ? starts(from - 1) : undefined }}
          more={{
            name: "Un compás después",
            onClick: from < bars - 1 ? starts(from + 1) : undefined,
          }}
        >
          Cambia
        </Nudge>
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="min-w-0 flex-1 text-sm leading-tight font-semibold desk:text-base">
            De a poco
            <p className="font-normal text-soft">compases</p>
          </div>
          <Segments
            label="De a poco"
            options={[0, ...GLIDES].map((over) => ({
              value: String(over),
              name: over === 0 ? "No" : String(over),
              said: over === 0 ? "No, de una" : `En ${countBars(over)}`,
            }))}
            value={String(scene.over ?? 0)}
            onChange={(over) => onChange({ ...scene, over: Number(over) })}
            className={CHOICES}
          />
        </div>
      </div>
    </div>
  );
}

/** Todos los renglones con los botones del mismo ancho, así se comparan de un vistazo. */
const CHOICES = "w-60 shrink-0 *:px-0 min-[400px]:w-64 desk:w-96 desk:*:text-base";

interface LineProps {
  name: string;
  picture?: ReactNode;
  /** Sus pistas no suenan todas igual. */
  mixed?: boolean;
  children: ReactNode;
}

const Line = ({ name, picture, mixed, children }: LineProps) => (
  <li className="flex min-w-0 items-center gap-2.5">
    <span className="flex min-w-0 flex-1 items-center gap-1.5 text-sm leading-tight font-semibold desk:text-base">
      {picture}
      <Name>{name}</Name>
      {mixed && <SlidersVertical aria-hidden className="size-4 shrink-0 text-bright" />}
    </span>
    {children}
  </li>
);

/** Lo que cambia, en pocas palabras: para saberlo sin abrir nada. */
export function sceneWords(song: Song, scene: Scene | undefined): string {
  if (!scene) return "";
  const families = rowsOf(song, false);
  const tracks = rowsOf(song, true);
  // La familia, si hace toda lo mismo. Si no, cada pista.
  const rows = families.flatMap((family) => {
    if (levelOf(family, scene) !== null) return [family];
    return tracks.filter((track) => family.tracks.includes(track.tracks[0] as string));
  });
  const those = (fits: (level: number) => boolean) =>
    rows.filter((row) => fits(levelOf(row, scene) ?? 1)).map(({ name }) => name);
  const said = (sign: string, names: readonly string[]) =>
    names.length > 0 ? [`${sign} ${names.join(", ")}`] : [];
  return [
    ...said(
      "sin",
      those((level) => level === 0),
    ),
    ...said(
      "menos",
      those((level) => level > 0 && level < 1),
    ),
    ...said(
      "más",
      those((level) => level > 1),
    ),
    ...(scene.pad === undefined ? [] : [scene.pad ? "con pad" : "sin pad"]),
    ...(scene.guide ? [GUIDE_WORDS[scene.guide]] : []),
    ...(scene.from ? [`desde el compás ${scene.from + 1}`] : []),
    ...(scene.over ? [`de a poco, en ${countBars(scene.over)}`] : []),
  ].join(" · ");
}
