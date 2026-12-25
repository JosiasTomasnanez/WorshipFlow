import { recall, remember } from "../ui/memory";

const AMPLE = "audio: más reserva";

/** Con lo común, este equipo no llegaba: tiene que preparar más sonido por adelantado. */
export const isAmple = () => recall(AMPLE) === true;

/** Vale desde la próxima vez que se prenda el sonido: una salida ya abierta no se puede cambiar. */
export const setAmple = (on: boolean) => remember(AMPLE, on || null);

/**
 * Cuánto le pide al equipo que prepare. Lo común tarda un poco más en responder a un toque que un juego, que
 * acá no importa, y aguanta mejor cuando está exigido. Lo otro es lo más que da un navegador.
 */
export const reserve = (): AudioContextLatencyCategory | number => (isAmple() ? 0.2 : "playback");
