import type { Ears, Measurements, Stretch } from "./measure";

export type Level = "ready" | "careful" | "no";

export interface Finding {
  level: Level | "tip";
  title: string;
  advice: string;
}

export interface Verdict {
  level: Level;
  headline: string;
  findings: readonly Finding[];
}

const HEADLINES: Record<Level, string> = {
  ready: "Listo para tocar en vivo",
  careful: "Sirve, con cuidado",
  no: "Este equipo no alcanza",
};

const SEVERITY = { tip: 0, ready: 0, careful: 1, no: 2 } as const;

/** Hasta acá se puede tapar con un silencio que casi no se nota. */
const TOLERABLE_LOSS = 0.25;
/** Una canción con 16 pistas ocupa más o menos esto. */
const SONG_BYTES = 250e6;

export const decimal = (value: number, digits = 1) =>
  value.toLocaleString("es-AR", { minimumFractionDigits: digits, maximumFractionDigits: digits });

export function judge(results: Measurements): Verdict {
  const findings = [...playback(results), ...sound(results), ...storage(results)];
  const level = worstOf(findings);
  return { level, headline: HEADLINES[level], findings };
}

/** Lo peor que se encontró es lo que vale para todo. */
export function worstOf(findings: readonly Finding[]): Level {
  const worst = Math.max(0, ...findings.map((finding) => SEVERITY[finding.level]));
  return worst === 2 ? "no" : worst === 1 ? "careful" : "ready";
}

export const NOT_OFFLINE: Finding = {
  level: "careful",
  title: "Todavía no se puede usar sin internet",
  advice:
    "La app no terminó de guardarse en este equipo. Con conexión, dejá abierto el inicio hasta que diga que ya funciona sin internet.",
};

export const INSTALL: Finding = {
  level: "tip",
  title: "Agregala a la pantalla de inicio",
  advice:
    "En Safari, tocá Compartir y después 'Agregar a inicio'. Si no ves Compartir, está adentro de los tres puntitos. Hacelo antes de armar tus canciones: lo que guardes en Safari no pasa a la app, y iPhone puede borrarlo si pasás días sin usarla.",
};

/** Lo que falta para poder tocar, o `null` si está todo. */
export function missing({ essentials, apple }: Measurements["environment"]): Finding | null {
  if (Object.values(essentials).every(Boolean)) return null;
  const update = apple
    ? "Actualizá el iPhone o iPad a iOS 16.4 o más nuevo y abrila en Safari."
    : "Actualizá Chrome, Edge o Safari a la última versión.";
  return essentials.files
    ? {
        level: "no",
        title: "Este navegador es viejo o está limitado",
        advice: `${update} Si la abriste desde WhatsApp o Facebook, abrila en el navegador.`,
      }
    : {
        level: "no",
        title: "Este navegador no deja guardar las pistas",
        advice: "Si es una ventana privada o de incógnito, abrila en una ventana común.",
      };
}

/** Por dónde dijo la persona que se oye algo. */
export type Side = "left" | "right" | "both" | "none";

/** Compara lo que se oyó con lo que se mandó: el click a la izquierda y el piano a la derecha. */
export function compareSides(click: Side, piano: Side): Ears {
  if (click === "none" || piano === "none") return "silent";
  if (click === "left" && piano === "right") return "separate";
  if (click === "right" && piano === "left") return "swapped";
  return "mixed";
}

const cuts = ({ dropouts, lost }: Stretch) => dropouts > 0 || lost > 0;
const missed = ({ steady, jumping }: Measurements) => steady.lost + jumping.lost > 0;
const times = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function playback(results: Measurements): Finding[] {
  const { steady, jumping, jumps, crashes, failedStems, ample } = results;
  const findings: Finding[] = [];
  const tidy = "Cerrá otras apps y pestañas, enchufá el cargador y sacá el ahorro de batería.";
  const close =
    missed(results) && !ample
      ? `La app ya anotó que este equipo necesita preparar más sonido por adelantado. ${tidy} Después repetí la prueba: puede que con eso alcance.`
      : `${tidy} Después probá de nuevo.`;
  if (cuts(steady)) {
    const bad = steady.dropouts > 2 || steady.lost > TOLERABLE_LOSS;
    findings.push({
      level: bad ? "no" : "careful",
      title: bad ? "El sonido se corta seguido" : "Hubo algún corte breve",
      advice: close,
    });
  } else if (cuts(jumping)) {
    findings.push({
      level: "careful",
      title: "Se cortó al saltar de una parte a otra",
      advice: close,
    });
  }
  if (ample && !missed(results)) {
    findings.push({
      level: "tip",
      title: "Prepara más sonido por adelantado",
      advice:
        "Hacía falta para que no se corte. Lo que toques se va a oír un instante más tarde, y un salto conviene pedirlo con un poco más de tiempo.",
    });
  }
  if (crashes > 0) {
    findings.push({
      level: "careful",
      title: `El sonido se cayó y se levantó solo ${times(crashes, "vez", "veces")}`,
      advice:
        "Siguió sonando, pero no debería pasar. Compartí este resultado para que se pueda revisar.",
    });
  }
  if (failedStems > 0) {
    findings.push({
      level: "no",
      title: `${times(failedStems, "pista no se pudo", "pistas no se pudieron")} leer`,
      advice: "Puede ser falta de espacio o un problema del almacenamiento del equipo.",
    });
  }
  if (!cuts(steady) && steady.margin < 1) {
    findings.push({
      level: "careful",
      title: "Lee las pistas con lo justo",
      advice: `La reserva bajó a ${decimal(steady.margin)} segundos. ${close}`,
    });
  }
  const slowest = Math.max(0, ...jumps);
  if (slowest > 1) {
    findings.push({
      level: "careful",
      title: `Preparar un salto tardó ${decimal(slowest)} segundos`,
      advice: "La música no se corta, pero el salto puede llegar un compás después de pedirlo.",
    });
  }
  return findings;
}

function sound({ ears, locked, environment }: Measurements): Finding[] {
  const findings: Finding[] = [];
  if (ears === "separate") {
    findings.push({
      level: "ready",
      title: "Izquierda y derecha salen separadas",
      advice: "Se puede mandar el click a un lado y la banda al otro.",
    });
  } else if (ears === "mixed") {
    findings.push({
      level: "careful",
      title: "Izquierda y derecha salen mezcladas",
      advice:
        "Si estás con el parlante del equipo es normal. Con auriculares o cable, revisá que el cable sea estéreo y que no esté activado el audio mono en Accesibilidad.",
    });
  } else if (ears === "swapped") {
    findings.push({
      level: "tip",
      title: "Los lados están al revés",
      advice: "Das vuelta los auriculares o los cables en la consola y listo.",
    });
  } else if (ears === "silent") {
    findings.push({
      level: "careful",
      title: "Un lado no se escucha",
      advice: "Revisá el volumen, el cable y que la ficha esté bien enchufada.",
    });
  }
  const keepOn = environment.wakeLock
    ? "Mientras se toca, la app deja la pantalla encendida sola. No la bloquees con el botón."
    : "Poné en 'nunca' el apagado automático de pantalla antes de tocar.";
  if (locked !== undefined && locked >= 0.97) {
    findings.push({
      level: "ready",
      title: "Sigue sonando con la pantalla bloqueada",
      advice: "Igual conviene dejarla encendida, para ver la letra y las partes.",
    });
  } else if (locked !== undefined) {
    findings.push({ level: "tip", title: "Se corta con la pantalla bloqueada", advice: keepOn });
  } else if (!environment.wakeLock) {
    findings.push({ level: "careful", title: "La pantalla se puede apagar sola", advice: keepOn });
  }
  return findings;
}

function storage({ environment }: Measurements): Finding[] {
  const findings: Finding[] = [];
  if (!environment.offline) findings.push(NOT_OFFLINE);
  const songs = environment.free === null ? null : Math.floor(environment.free / SONG_BYTES);
  if (songs !== null && songs < 15) {
    findings.push({
      level: "careful",
      title: `Entran unas ${songs} canciones`,
      advice: "Liberá espacio antes de descargar un repertorio.",
    });
  }
  if (environment.apple && !environment.installed) findings.push(INSTALL);
  return findings;
}
