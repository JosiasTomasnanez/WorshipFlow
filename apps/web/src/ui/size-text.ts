/** Cuánto pesa algo, como lo dice el celu. */
export function sizeText(bytes: number): string {
  const megas = Math.max(1, Math.round(bytes / 1e6));
  return megas < 1000 ? `${megas} MB` : `${(megas / 1000).toFixed(1).replace(".", ",")} GB`;
}
