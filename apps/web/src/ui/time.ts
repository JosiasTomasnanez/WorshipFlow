/** Sumando compases, un minuto justo puede dar una nada menos. */
const CRUMB = 1e-6;

/** Segundos como los muestra un reproductor: 3:07. */
export const minutes = (seconds: number) => {
  const whole = Math.floor(seconds + CRUMB);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

/** Con su palabra: un número suelto no dice si son golpes, compases o segundos. */
export const beats = (count: number) => (count === 1 ? "1 golpe" : `${count} golpes`);
export const bars = (count: number) => (count === 1 ? "1 compás" : `${count} compases`);
/** Un largo que puede no ser de compases enteros. */
export const barsAndBeats = (whole: number, loose: number) =>
  loose > 0 ? `${bars(whole)} y ${beats(loose)}` : bars(whole);
