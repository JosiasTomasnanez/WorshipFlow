import { FileAudio, Upload, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { SOUNDS, type Sound } from "../audio/protocol";
import {
  dropStroke,
  keepStroke,
  StrokeError,
  type StrokeId,
  type StrokeProblem,
  useOwnStrokes,
} from "./own-click";

const NAMES: Record<Sound, string> = {
  ...{ beep: "Bip", soft: "Suave", digital: "Reloj" },
  ...{ wood: "Madera", sticks: "Baquetas", rim: "Aro" },
  ...{ claves: "Claves", cowbell: "Cencerro", bell: "Campana" },
  ...{ clap: "Palmas", shaker: "Maraca", own: "Uno propio" },
};

const PROBLEMS: Record<StrokeProblem, string> = {
  unreadable: "Ese archivo no es un sonido que se pueda abrir. Probá con un WAV o un MP3.",
  silent: "En ese archivo no se oye nada. Probá con otro.",
  long: "Es muy pesado para ser un golpe. Elegí un sonido corto, de menos de un segundo.",
  full: "No se pudo guardar: puede que este equipo no tenga lugar.",
};

const KEY =
  "key flex min-h-12 items-center justify-center gap-1.5 rounded-xl px-1.5 text-center text-base leading-tight font-semibold tracking-tight transition-[filter,scale] active:scale-[0.98] aria-pressed:key-lit";

interface ClickSoundsProps {
  sound: Sound;
  onChange: (sound: Sound) => void;
  onHear: () => void;
}

/** Con qué suena el click. El último es el que traigan ustedes. */
export function ClickSounds({ sound, onChange, onHear }: ClickSoundsProps) {
  const own = useOwnStrokes();
  const [problem, setProblem] = useState<StrokeProblem | null>(null);
  const missing = own?.beat === null;
  // Quedó elegido y ya no está: suena el de siempre, y se dice.
  const chosen = sound === "own" && missing ? "beep" : sound;
  const change = async (work: Promise<void>, after: Sound) => {
    setProblem(null);
    try {
      await work;
      onChange(after);
      onHear();
    } catch (error) {
      setProblem(error instanceof StrokeError ? error.problem : "full");
    }
  };
  const bring = (id: StrokeId) => (file: File) => change(keepStroke(id, file), "own");
  return (
    <div>
      <fieldset aria-label="Sonido del click" className="grid grid-cols-3 gap-2">
        {SOUNDS.map((one) =>
          one === "own" && missing ? (
            <Bring key={one} label={NAMES.own} onFile={bring("beat")} className={KEY}>
              <Upload aria-hidden className="size-4.5 shrink-0" />
              {NAMES.own}
            </Bring>
          ) : (
            <button
              key={one}
              type="button"
              aria-pressed={one === chosen}
              onClick={() => onChange(one)}
              className={KEY}
            >
              {NAMES[one]}
            </button>
          ),
        )}
      </fieldset>
      {chosen === "own" && own?.beat != null && (
        <div className="mt-3 space-y-2">
          <Row what="Los golpes" name={own.beat}>
            <Bring label="Cambiar el sonido" onFile={bring("beat")} className={SMALL}>
              Cambiar
            </Bring>
            <Drop
              label="Sacar el sonido propio"
              onDrop={() => change(dropStroke("beat"), "beep")}
            />
          </Row>
          <Row what="El primero del compás" name={own.first ?? "El mismo, más agudo"}>
            <Bring label="Elegir otro para el primero" onFile={bring("first")} className={SMALL}>
              {own.first === null ? "Elegir otro" : "Cambiar"}
            </Bring>
            {own.first !== null && (
              <Drop
                label="Sacar el del primero"
                onDrop={() => change(dropStroke("first"), "own")}
              />
            )}
          </Row>
        </div>
      )}
      {problem && (
        <p role="alert" data-tone="careful" className="mt-2 text-sm text-pretty text-bright">
          {PROBLEMS[problem]}
        </p>
      )}
    </div>
  );
}

const SMALL =
  "key inline-flex min-h-11 shrink-0 items-center rounded-xl px-3 text-sm font-semibold transition active:scale-[0.98]";

/** Qué suena, de dónde salió, y cómo cambiarlo. */
const Row = ({ what, name, children }: { what: string; name: string; children: ReactNode }) => (
  <div className="flex items-center gap-2">
    <FileAudio aria-hidden className="size-5 shrink-0 text-soft" />
    <p className="min-w-0 grow leading-tight">
      <span className="block font-semibold">{what}</span>
      <span className="block truncate text-sm text-soft">{name}</span>
    </p>
    {children}
  </div>
);

const Drop = ({ label, onDrop }: { label: string; onDrop: () => void }) => (
  <button type="button" aria-label={label} onClick={onDrop} className={`${SMALL} px-2.5!`}>
    <X aria-hidden className="size-5" />
  </button>
);

interface BringProps {
  /** Lo oye quien usa un lector de pantalla. */
  label: string;
  onFile: (file: File) => void;
  className: string;
  children: ReactNode;
}

/** El botón del navegador para elegir un archivo no se puede cambiar: se usa el suyo, con otra cara. */
const Bring = ({ label, onFile, className, children }: BringProps) => (
  <label
    className={`${className} cursor-pointer has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-bright`}
  >
    {children}
    <input
      type="file"
      aria-label={label}
      accept="audio/*,.wav,.mp3,.m4a,.aif,.aiff,.flac,.ogg"
      onChange={({ currentTarget }) => {
        const [file] = currentTarget.files ?? [];
        // Si no, elegir otra vez el mismo no haría nada.
        currentTarget.value = "";
        if (file) onFile(file);
      }}
      className="sr-only"
    />
  </label>
);
