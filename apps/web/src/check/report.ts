import type { History } from "../live/cuts";
import type { Ears, Measurements, Stretch } from "./measure";
import { decimal, type Verdict } from "./verdict";

const EARS: Record<Ears, string> = {
  separate: "separadas",
  swapped: "al revés",
  mixed: "mezcladas",
  silent: "falta un lado",
};

const yes = (value: boolean) => (value ? "sí" : "no");

const stretch = ({ seconds, dropouts, lost, margin }: Stretch) =>
  `${decimal(seconds, 0)} s, ${dropouts} cortes, ${decimal(lost * 1000, 0)} ms perdidos, reserva mínima ${decimal(margin)} s`;

const reserve = (ample: boolean) => `con ${ample ? "más reserva" : "la reserva común"}`;

const past = ({ played, sound, tracks, ample }: History) =>
  played < 1
    ? "Tocando: todavía nada"
    : `Tocando, ${decimal(played / 60, 0)} minutos ${reserve(ample)}: ${sound} cortes del sonido y ${tracks} de las pistas`;

/** El resultado para compartir. No lleva nada que identifique a la persona. */
export function report(verdict: Verdict, results: Measurements): string {
  const { environment, jumps } = results;
  const slowest = Math.max(0, ...jumps);
  return [
    `WorshipFlow: ${verdict.headline.toLowerCase()}`,
    environment.device,
    "",
    ...verdict.findings.map((finding) => `- ${finding.title}`),
    ...(verdict.findings.length ? [""] : []),
    `${results.stems} pistas: ${stretch(results.steady)}`,
    `Con ${jumps.length} saltos: ${stretch(results.jumping)}; el más lento, ${decimal(slowest, 2)} s`,
    `Velocidad para guardar: ${decimal(results.speed, 0)} veces el tiempo real`,
    `Demora del sonido: ${decimal(results.latency * 1000, 0)} ms, ${reserve(results.ample)}. Canales de salida: ${results.channels}`,
    past(results.history),
    `Izquierda y derecha: ${results.ears ? EARS[results.ears] : "sin probar"}`,
    `Pantalla bloqueada: ${results.locked === undefined ? "sin probar" : `sonó el ${decimal(results.locked * 100, 0)} %`}`,
    `Espacio libre: ${environment.free === null ? "?" : decimal(environment.free / 1e9)} GB. Núcleos: ${environment.cores ?? "?"}`,
    `Instalada: ${yes(environment.installed)}. Se abre sin internet: ${yes(environment.offline)}. Descargas protegidas: ${yes(environment.persisted)}. Pantalla encendida: ${yes(environment.wakeLock)}. MIDI: ${yes(environment.midi)}`,
    `Reinicios: ${results.crashes}. Pistas con error: ${results.failedStems}. Memoria compartida: ${yes(environment.sharedMemory)}`,
  ].join("\n");
}
