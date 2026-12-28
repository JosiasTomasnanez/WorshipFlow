/** Falta lugar, y se supo antes de empezar. Son megas. */
export class NoRoom extends Error {
  readonly needed: number;

  constructor(needed: number) {
    super(`hacen falta ${needed} MB`);
    this.needed = needed;
  }
}

/**
 * Es mejor saberlo ahora que después de esperar unos minutos. No entra seguro si no hay ni `least`; lo que se
 * le dice a la persona es `likely`.
 */
export async function checkRoom(least: number, likely: number) {
  const { quota, usage } = (await navigator.storage.estimate?.().catch(() => null)) ?? {};
  if (quota === undefined || usage === undefined) return;
  if (quota - usage < least) throw new NoRoom(Math.ceil(likely / 1e6));
}
