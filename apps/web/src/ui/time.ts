/** Segundos como los muestra un reproductor: 3:07. */
export const minutes = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** Con su palabra: un número suelto no dice si son golpes, compases o segundos. */
export const beats = (count: number) => (count === 1 ? "1 golpe" : `${count} golpes`);
export const bars = (count: number) => (count === 1 ? "1 compás" : `${count} compases`);
