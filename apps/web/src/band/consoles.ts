import type { Meters } from "../live/meters";
import type { Mix } from "../live/mix";
import type { Down } from "./wire";

/**
 * Cuánto dura abierta si ese equipo no lo repite, en milisegundos. Si el wifi se tapó, lo que se le siga mandando
 * se junta: con esto se frena solo, antes de que haya que cortarle.
 */
const OPEN = 2500;
/** Cada cuánto se le cuenta lo que cambió. Con una perilla en movimiento cambia en cada cuadro. */
const MIX_EVERY = 60;
const LEVELS_EVERY = 80;

interface Console {
  until: number;
  /** Lo último que se le contó: de qué canción, la mezcla y hasta qué pedido suyo. */
  song: number;
  mix: Mix | null;
  told: number;
  toldAt: number;
  levels: string;
  levelsAt: number;
  /** El último pedido suyo que llegó. */
  got: number;
}

/** Las mezclas que están a la vista en otros equipos. A los demás no se les manda nada de esto. */
export class Consoles {
  readonly #open = new Map<number, Console>();

  /** La están mirando. Hay que repetirlo cada tanto. */
  keep(who: number, now: number) {
    const until = now + OPEN;
    const known = this.#open.get(who);
    if (known) known.until = until;
    else {
      const [mix, levels] = [null, ""];
      const times = { toldAt: Number.NEGATIVE_INFINITY, levelsAt: Number.NEGATIVE_INFINITY };
      this.#open.set(who, { until, song: 0, mix, told: 0, levels, got: 0, ...times });
    }
  }

  close(who: number) {
    this.#open.delete(who);
  }

  /** Llegó lo que movió ese equipo. Se le contesta igual si no se hizo: así ve cómo quedó de verdad. */
  got(who: number, number: number) {
    const open = this.#open.get(who);
    if (open) open.got = number;
  }

  tell(
    now: number,
    song: number,
    mix: Mix,
    meters: Meters | null,
    send: (to: number, news: Down) => void,
  ) {
    let levels: number[] | null = null;
    for (const [who, open] of this.#open) {
      if (now > open.until) {
        this.#open.delete(who);
        continue;
      }
      const other = open.song !== song;
      const news = other || open.mix !== mix || open.told !== open.got;
      if (news && (other || now - open.toldAt >= MIX_EVERY)) {
        Object.assign(open, { song, mix, told: open.got, toldAt: now });
        send(who, { type: "mix", song, mix, got: open.got });
      }
      if (now - open.levelsAt < LEVELS_EVERY) continue;
      open.levelsAt = now;
      levels ??= levelsOf(mix, meters);
      const text = levels.join();
      if (text === open.levels) continue;
      open.levels = text;
      send(who, { type: "levels", levels });
    }
  }
}

/** Los dos lados de la salida, y los de cada perilla en el orden de la mezcla. En milésimas. */
function levelsOf({ groups, tracks }: Mix, meters: Meters | null): number[] {
  if (!meters) return [];
  const both = (level: (side: 0 | 1) => number) =>
    ([0, 1] as const).map((side) => Math.round(level(side) * 1000));
  return [
    ...both((side) => meters.outputLevel(side)),
    ...[...groups, ...tracks].flatMap((channel) => both((side) => meters.level(channel, side))),
  ];
}
