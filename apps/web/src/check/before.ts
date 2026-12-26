/** Lo que conviene mirar un rato antes de tocar, y qué hacer con lo que no está bien. */
import type { Offline } from "../ui/offline";
import { type Finding, INSTALL, type Level, NOT_OFFLINE, type Verdict, worstOf } from "./verdict";

/** Cómo está una canción en este equipo. */
export interface SongState {
  title: string;
  /** No está cargada, o la borraron. */
  absent?: boolean;
  /** Cuántas de sus pistas ya no están enteras. */
  lost?: number;
  /** Va en otro tono o a otro tempo, y todavía no está hecha. */
  making?: boolean;
  /** No se la pudo hacer. */
  failed?: string;
  /** Le falta el tempo, o los nombres de las partes. */
  unready?: string | null;
}

/** Por dónde sale el sonido, si se sabe. */
export type Output = "wired" | "usb" | "bluetooth" | "speaker" | "other";

/** Lo que solo sabe la app de Android. */
export interface Sound {
  /** De 0 a 1. */
  volume: number;
  output: Output;
  /** Los avisos de otras apps no suenan. */
  quiet: boolean;
}

export interface Condition {
  offline: Offline;
  /** En Safari, sin agregar al inicio. */
  loose: boolean;
  /** `null` si el navegador no lo dice. */
  battery: { level: number; charging: boolean } | null;
  sound: Sound | null;
  /** Lugar libre, en bytes. */
  free: number | null;
  /** Es un celu o una tablet. */
  handheld: boolean;
  /** Por cuántos canales va a salir, si eligieron que cada cosa vaya por el suyo. */
  spread: number | null;
  /** A qué programa se le avisa mientras se toca, y si está conectado. `null` si a ninguno. */
  told: { to: string; there: boolean } | null;
}

const URGENCY: Record<Finding["level"], number> = { no: 0, careful: 1, ready: 2, tip: 3 };

const HEADLINES: Record<Level, string> = {
  ready: "Está todo listo",
  careful: "Se puede tocar, pero mirá esto",
  no: "Falta algo para tocar",
};

export function judgeBefore(songs: readonly SongState[], condition: Condition): Verdict {
  const findings = [...about(songs), ...equipment(condition)];
  // Lo que hay que resolver va arriba.
  findings.sort((one, other) => URGENCY[one.level] - URGENCY[other.level]);
  const level = worstOf(findings);
  return { level, headline: HEADLINES[level], findings };
}

/** De Android llega como «90 wired quiet». */
export function readSound(text: string): Sound | null {
  const [, volume, output, quiet] =
    /^(\d+) (wired|usb|bluetooth|speaker|other) (quiet|loud)$/.exec(text) ?? [];
  return volume && output
    ? { volume: Number(volume) / 100, output: output as Output, quiet: quiet === "quiet" }
    : null;
}

const together = new Intl.ListFormat("es");
const named = (songs: readonly SongState[]) =>
  together.format(songs.map(({ title }) => `«${title}»`));
const percent = (part: number) => `${Math.round(part * 100)}\u00a0%`;

/** Un problema que tienen una o varias canciones, dicho una sola vez. */
function shared(
  songs: readonly SongState[],
  level: Level,
  one: string,
  many: string,
  advice: string,
): Finding[] {
  if (songs.length === 0) return [];
  return [{ level, title: `${named(songs)} ${songs.length === 1 ? one : many}`, advice }];
}

function about(songs: readonly SongState[]): Finding[] {
  if (songs.length === 0) return [];
  const absent = songs.filter((song) => song.absent);
  const lost = songs.filter((song) => song.lost);
  const failed = songs.filter((song) => song.failed);
  const making = songs.filter((song) => song.making);
  const unready = songs.filter((song) => song.unready);
  const tracks = lost.reduce((sum, song) => sum + (song.lost ?? 0), 0);
  const bad = [
    ...shared(
      absent,
      "no",
      "no está en este equipo",
      "no están en este equipo",
      "Cargá sus pistas, o abrí la copia que te hayan mandado del otro equipo.",
    ),
    ...shared(
      lost,
      "no",
      tracks === 1 ? "perdió una pista" : `perdió ${tracks} pistas`,
      `perdieron ${tracks} pistas`,
      "Donde falta una pista habría silencio. Se arregla cargando la canción de nuevo.",
    ),
    ...failed.map(
      ({ title, failed = "" }): Finding => ({
        level: "careful",
        title: `«${title}» no se pudo preparar en ese tono o tempo`,
        advice: failed,
      }),
    ),
    ...shared(
      making,
      "careful",
      "se está preparando",
      "se están preparando",
      "Falta terminar el nuevo tono o tempo. Dejá la app abierta unos minutos: esto se actualiza solo.",
    ),
    ...unready.map(
      ({ title, unready }): Finding => ({
        level: "careful",
        title: `«${title}» quedó sin revisar`,
        advice: `${unready}. Se corrige con «Ajustar», en el inicio.`,
      }),
    ),
  ];
  if (bad.some(({ level }) => level === "no")) return bad;
  const whole: Finding = {
    level: "ready",
    title:
      songs.length === 1 ? "La canción está entera" : `Las ${songs.length} canciones están enteras`,
    advice: "Todas sus pistas están guardadas en este equipo.",
  };
  return [whole, ...bad];
}

/** Con menos que esto y sin enchufar, muchos equipos se ponen a ahorrar. */
const LOW_BATTERY = 0.5;
const LOW_VOLUME = 0.7;
/** Con menos lugar que esto, el sistema puede empezar a borrar. */
const TIGHT = 200e6;

const toldTo = ({ to, there }: NonNullable<Condition["told"]>): Finding =>
  there
    ? {
        level: "ready",
        title: `Conectado: ${to}`,
        advice: "La app le avisa qué letra va o qué parte empieza.",
      }
    : {
        level: "careful",
        title: `No se ve ${to}`,
        advice:
          "Es a quien la app le avisa qué letra va o qué parte empieza. Fijate que esté abierto y conectado, o cambialo en «Letra y luces».",
      };

function equipment(condition: Condition): Finding[] {
  const { offline, loose, battery, sound, free, handheld, spread, told } = condition;
  const findings: Finding[] = [
    offline === "yes"
      ? { level: "ready", title: "Funciona sin internet", advice: "La app está guardada entera." }
      : NOT_OFFLINE,
  ];
  if (loose) findings.push({ ...INSTALL, level: "careful" });
  if (free !== null && free < TIGHT) {
    findings.push({
      level: "careful",
      title: "Queda muy poco lugar",
      advice:
        "Con el equipo lleno, el sistema puede borrar pistas para hacerse espacio. Liberá algo antes.",
    });
  }
  if (spread !== null) findings.push(channels(spread));
  if (told) findings.push(toldTo(told));
  findings.push(power(battery));
  if (sound) findings.push(...output(sound));
  else {
    findings.push({
      level: "tip",
      title: "Subí el volumen casi al máximo",
      advice:
        "Lo demás se regula en la consola. Con el volumen bajo se oye más el ruido del cable.",
    });
    if (handheld) findings.push({ level: "tip", ...INTERRUPTIONS });
  }
  return findings;
}

const channels = (outputs: number): Finding =>
  outputs > 2
    ? {
        level: "ready",
        title: `Sale por ${outputs} canales`,
        advice: "Cada cosa por el suyo, como lo elegiste en «Salidas a la consola».",
      }
    : {
        level: "careful",
        title: "No se ve la consola",
        advice:
          "Este equipo ahora tiene dos salidas, y saldría todo por ahí, como con el cable. Enchufala por USB y elegila como salida de sonido de la compu.",
      };

function power(battery: Condition["battery"]): Finding {
  if (!battery) {
    return {
      level: "tip",
      title: "Fijate en la batería",
      advice: "Desde acá no se puede ver. Dejalo enchufado, y sin el modo de bajo consumo.",
    };
  }
  const { level, charging } = battery;
  if (charging) {
    return {
      level: "ready",
      title: level < 1 ? `Enchufado, con ${percent(level)} de batería` : "Enchufado",
      advice: "Dejalo así mientras tocan.",
    };
  }
  return level < LOW_BATTERY
    ? {
        level: "careful",
        title: `Batería: ${percent(level)}, sin enchufar`,
        advice:
          "Enchufalo. Con poca batería, muchos equipos frenan las apps y el sonido se puede cortar.",
      }
    : {
        level: "ready",
        title: `Batería: ${percent(level)}`,
        advice: "Si podés, igual dejalo enchufado.",
      };
}

const INTERRUPTIONS = {
  title: "Activá «No molestar»",
  advice:
    "Si llega un mensaje o una llamada, el aviso se oye por los parlantes junto con la música.",
};

const OUTPUTS: Record<Output, Finding | null> = {
  wired: {
    level: "ready",
    title: "Sale por el cable",
    advice: "Está enchufado en la ficha de auriculares.",
  },
  usb: {
    level: "ready",
    title: "Sale por USB",
    advice: "Por la placa o el adaptador que está enchufado.",
  },
  bluetooth: {
    level: "careful",
    title: "Está saliendo por Bluetooth",
    advice: "Se oye más tarde y se puede cortar. Para tocar, conectalo con un cable.",
  },
  speaker: {
    level: "careful",
    title: "No hay ningún cable enchufado",
    advice: "Saldría por el parlante del equipo. Si ya lo enchufaste, empujá bien la ficha.",
  },
  other: null,
};

function output({ volume, output, quiet }: Sound): Finding[] {
  const by = OUTPUTS[output];
  return [
    ...(by ? [by] : []),
    volume < LOW_VOLUME
      ? {
          level: "careful",
          title: `El volumen del equipo está en ${percent(volume)}`,
          advice:
            "Subilo casi al máximo y regulá en la consola: si no, se oye más el ruido del cable.",
        }
      : {
          level: "ready",
          title: `Volumen del equipo: ${percent(volume)}`,
          advice: "Lo demás se regula en la consola.",
        },
    quiet
      ? {
          level: "ready",
          title: "Los avisos no van a sonar",
          advice: "Está en silencio o en «No molestar».",
        }
      : { level: "careful", ...INTERRUPTIONS },
  ];
}
