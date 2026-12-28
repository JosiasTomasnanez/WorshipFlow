import { ChevronLeft, ChevronRight, Hand } from "lucide-react";
import { useState } from "react";
import { Lights } from "../live/counter";
import {
  agreed,
  mainTempo,
  metered,
  nudged,
  pulse,
  scaled,
  type Tempo,
  tapped,
  turned,
} from "../song/grid";
import { NO_TEMPO, type Recording, retimed, type TempoSource } from "../song/recording";
import { Button } from "../ui/button";
import { Segments } from "../ui/segments";
import { useFrame } from "../ui/use-frame";
import { Card, Hint, SMALL } from "./card";
import { TapSheet } from "./tap-sheet";
import type { Listen } from "./use-listen";
import type { Edit } from "./use-recording";

const SOURCES: Record<TempoSource, string> = {
  click: "Sale del click que trae la canción.",
  music: "Se calculó escuchando a la banda. Escuchala con el click y fijate que vayan juntos.",
  guess: "",
  hand: "Lo marcaron ustedes.",
};

const METERS = ["2/4", "3/4", "4/4", "6/8", "12/8"];
/** Lo que se corre el click con cada toque, en segundos. Menos no se nota. */
const STEP = 0.01;

interface ClickCardProps {
  recording: Recording;
  /** Llegó lo que hace falta para rehacer el dibujo. */
  ready: boolean;
  edit: Edit;
  listen: Listen;
}

/** El tempo y el compás: de acá sale el click, y dónde cae cada salto. */
export function ClickCard({ recording, ready, edit, listen }: ClickCardProps) {
  const { tempo, tempoSource } = recording;
  const [tapping, setTapping] = useState(false);
  const main = mainTempo(tempo) ?? NO_TEMPO;
  const meter = `${main.beatsPerBar}/${main.beatUnit}`;
  const retime = (change: (tempo: readonly Tempo[]) => readonly Tempo[]) =>
    edit((now, outlines) => {
      const next = change(now.tempo);
      return next === now.tempo ? now : retimed(now, next, outlines);
    });
  const mark = (taps: readonly number[]) => {
    const hand = tapped(taps, main);
    if (!hand) return;
    edit((now, outlines) => {
      const heard = now.tempoSource === "click" || now.tempoSource === "music";
      const known = heard ? agreed(hand, now.tempo) : null;
      const next = retimed(now, known ?? [hand], outlines);
      return { ...next, tempoSource: known ? now.tempoSource : "hand" };
    });
  };
  const bpm = Math.round(pulse(main) * 10) / 10;
  return (
    <Card
      title="Click"
      alert={
        tempoSource === "guess"
          ? "No se encontró el tempo. Marcalo con el dedo mientras suena la canción."
          : undefined
      }
      aside={<Beat listen={listen} beatsPerBar={main.beatsPerBar} />}
    >
      <p className="font-mono text-4xl leading-none font-semibold tracking-tighter">
        {bpm.toLocaleString("es")}
        <span className="ml-2 font-sans text-base font-normal tracking-normal text-soft">
          golpes por minuto
        </span>
      </p>
      {tempoSource !== "guess" && (
        <Hint>
          {tempo.length > 1
            ? `${SOURCES[tempoSource]} La canción cambia de tempo, y el click la sigue.`
            : SOURCES[tempoSource]}
        </Hint>
      )}
      <fieldset disabled={!ready} aria-label="Corregir el click" className="space-y-3">
        <Segments
          label="Compás"
          options={[...new Set([...METERS, meter])].map((name) => ({ value: name, name }))}
          value={meter}
          onChange={(next) => {
            const [beats = 4, unit = 4] = next.split("/").map(Number);
            if (next !== meter) retime((tempo) => metered(tempo, beats, unit));
          }}
        />
        <Button
          icon={Hand}
          main={tempoSource === "guess"}
          className={`${SMALL} w-full`}
          onClick={() => {
            setTapping(true);
            listen.band(listen.on ? listen.seconds() : recording.sound.start);
          }}
        >
          Marcarlo con el dedo
        </Button>
        <div className="grid grid-cols-2 gap-2">
          <Button className={SMALL} onClick={() => retime((tempo) => scaled(tempo, 0.5))}>
            A la mitad
          </Button>
          <Button className={SMALL} onClick={() => retime((tempo) => scaled(tempo, 2))}>
            Al doble
          </Button>
        </div>
        <Shift name="Correrlo un golpe" onShift={(way) => retime((tempo) => turned(tempo, way))} />
        <Shift
          name="Correrlo apenas"
          onShift={(way) => retime((tempo) => nudged(tempo, way * STEP))}
        />
      </fieldset>
      {tapping && (
        <TapSheet
          listen={listen}
          like={main}
          onDone={mark}
          onClose={() => {
            setTapping(false);
            // Con el click puesto se oye enseguida si quedó bien.
            if (listen.on) listen.from(listen.seconds());
          }}
        />
      )}
    </Card>
  );
}

interface ShiftProps {
  name: string;
  onShift: (way: -1 | 1) => void;
}

/** Corre el click para un lado o para el otro. */
function Shift({ name, onShift }: ShiftProps) {
  return (
    <div className="flex items-center gap-2">
      <span className="flex-1 text-sm text-soft">{name}</span>
      <Button
        aria-label={`${name}, para antes`}
        className={`${SMALL} px-3!`}
        onClick={() => onShift(-1)}
      >
        <ChevronLeft aria-hidden className="size-5" />
      </Button>
      <Button
        aria-label={`${name}, para después`}
        className={`${SMALL} px-3!`}
        onClick={() => onShift(1)}
      >
        <ChevronRight aria-hidden className="size-5" />
      </Button>
    </div>
  );
}

/** El golpe por el que va, para verlo además de oírlo. */
function Beat({ listen: { stage }, beatsPerBar }: { listen: Listen; beatsPerBar: number }) {
  const [beat, setBeat] = useState(-1);
  useFrame(() => {
    const view = stage?.view();
    setBeat(view?.mode === "playing" ? view.beat : -1);
  });
  return <Lights beatsPerBar={beatsPerBar} beat={beat} />;
}
