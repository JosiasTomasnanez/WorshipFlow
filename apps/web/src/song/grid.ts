/** Dónde cae cada compás de una grabación. Todo en segundos desde el principio de los archivos. */

/** Un tramo con el mismo pulso. Empieza en el uno de un compás y llega hasta donde empieza el próximo. */
export interface Tempo {
  start: number;
  /** Negras por minuto, aunque el compás se cuente en corcheas. */
  bpm: number;
  beatsPerBar: number;
  beatUnit: number;
  /** Compases que dura. */
  bars: number;
  /** A qué tempo llega, si va cambiando de a poco. */
  endBpm?: number | undefined;
}

/** Los golpes de un compás. El primero es el uno. */
export type Bar = readonly number[];

const beatLength = ({ bpm, beatUnit }: Tempo) => 240 / (bpm * beatUnit);
const barLength = (tempo: Tempo) => beatLength(tempo) * tempo.beatsPerBar;

/** Cuándo cae un golpe de un tramo. Antes del primero sigue para atrás con el mismo pulso. */
function beatTime(tempo: Tempo, beat: number): number {
  const { start, bpm, endBpm, beatUnit, beatsPerBar, bars } = tempo;
  if (endBpm === undefined || beat < 0) return start + beat * beatLength(tempo);
  const quarters = (beat * 4) / beatUnit;
  const all = (bars * beatsPerBar * 4) / beatUnit;
  const lasts = (120 * all) / (bpm + endBpm);
  if (quarters >= all) return start + lasts + ((quarters - all) * 60) / endBpm;
  // Cambia parejo: los golpes recorridos crecen con el cuadrado del tiempo.
  const growth = (endBpm - bpm) / lasts;
  return start + (120 * quarters) / (bpm + Math.sqrt(bpm ** 2 + 120 * growth * quarters));
}

const barOf = (tempo: Tempo, bar: number): Bar =>
  Array.from({ length: tempo.beatsPerBar }, (_, beat) =>
    beatTime(tempo, bar * tempo.beatsPerBar + beat),
  );

/** Todos los compases desde el 0, cada uno con su tramo. El último tramo no termina nunca. */
function* counted(tempos: readonly Tempo[]): Generator<{ beats: Bar; tempo: Tempo }> {
  for (const [which, tempo] of tempos.entries()) {
    const limit = (tempos[which + 1]?.start ?? Number.POSITIVE_INFINITY) - beatLength(tempo) / 2;
    for (let bar = 0; ; bar++) {
      const beats = barOf(tempo, bar).filter((time) => time < limit);
      if (beats.length === 0) break;
      yield { beats, tempo };
    }
  }
}

/**
 * Tantos compases desde el compás `first`. El 0 es el primero del primer tramo, y los de antes siguen
 * con su pulso. El último de un tramo puede quedar más corto, si el siguiente empieza antes.
 */
export function bars(tempos: readonly Tempo[], first: number, count: number): Bar[] {
  const found: Bar[] = [];
  const [opening] = tempos;
  if (!opening) return found;
  for (let bar = first; bar < 0 && found.length < count; bar++) found.push(barOf(opening, bar));
  if (found.length >= count) return found;
  let index = 0;
  for (const { beats } of counted(tempos)) {
    if (index++ >= first) found.push(beats);
    if (found.length >= count) break;
  }
  return found;
}

/** En qué figura se cuentan los golpes de cada compás, desde el compás `first`. */
export function unitsOf(tempos: readonly Tempo[], first: number, count: number): number[] {
  const found: number[] = [];
  const [opening] = tempos;
  if (!opening || count <= 0) return found;
  let index = 0;
  for (const { tempo } of counted(tempos)) {
    if (index++ >= first) found.push(tempo.beatUnit);
    if (found.length >= count) break;
  }
  return found;
}

/** Un compás que ya se sabe dónde cae. */
export interface Placed {
  /** En segundos. */
  start: number;
  beats: number;
  beatUnit: number;
}

/**
 * Los tramos que caen en esos compases, uno atrás del otro hasta `end`. Cada tramo empieza justo, y adentro ningún
 * compás se aparta más de `slack` segundos.
 */
export function gridOf(all: readonly Placed[], end: number, slack: number): Tempo[] {
  const starts = [...all.map(({ start }) => start), end];
  const tempos: Tempo[] = [];
  /** El tempo que pasa por todos los compases entre esos dos, si hay uno. */
  const fitting = (from: number, to: number): number | null => {
    const { start, beats, beatUnit } = all[from] as Placed;
    const exact = (240 * beats * (to - from)) / (beatUnit * ((starts[to] as number) - start));
    const fits = (bpm: number) =>
      starts
        .slice(from + 1, to + 1)
        .every(
          (time, n) => Math.abs(start + ((n + 1) * 240 * beats) / (bpm * beatUnit) - time) <= slack,
        );
    // Si es uno redondo, mejor: es el que eligió quien la grabó.
    return [Math.round(exact), Math.round(exact * 100) / 100, exact].find(fits) ?? null;
  };
  for (let from = 0; from < all.length; ) {
    const { start, beats, beatUnit } = all[from] as Placed;
    let to = from + 1;
    let bpm = fitting(from, to) as number;
    for (; all[to]?.beats === beats && all[to]?.beatUnit === beatUnit; to++) {
      const next = fitting(from, to + 1);
      if (next === null) break;
      bpm = next;
    }
    tempos.push({ start, bpm, beatsPerBar: beats, beatUnit, bars: to - from });
    from = to;
  }
  return tempos;
}

/** En qué compás cae un momento. Puede ser negativo: es antes del primer tramo. */
export function barAt(tempos: readonly Tempo[], seconds: number): number {
  const [opening] = tempos;
  if (!opening) return 0;
  // Las cuentas con decimales pueden dejar un compás un pelo después de donde empieza.
  const at = seconds + 1e-6;
  if (at < opening.start) return Math.floor((at - opening.start) / barLength(opening));
  let count = 64;
  for (;;) {
    const all = bars(tempos, 0, count);
    if ((all.at(-1)?.[0] ?? 0) > at)
      return all.findLastIndex((beats) => (beats[0] as number) <= at);
    count *= 2;
  }
}

/** El compás que empieza más cerca de un momento. Justo por la mitad, el de antes. */
export function nearestBar(tempos: readonly Tempo[], seconds: number): number {
  const bar = barAt(tempos, seconds);
  const [here = [], next = []] = bars(tempos, bar, 2);
  return seconds - (here[0] as number) <= (next[0] as number) - seconds ? bar : bar + 1;
}

/** Qué compases se tocan. */
export interface Span {
  first: number;
  bars: number;
  /** Cuántos golpes antes del primer compás ya se oye algo. */
  pickup: number;
}

/** Lo que empieza a sonar apenas antes del uno ya es de ese compás. */
export const EARLY = 0.08;
/** Y lo que queda sonando apenas después, del anterior. */
export const LATE = 0.2;

/** De una grabación que suena entre dos momentos, los compases que valen la pena. */
export function trim(tempos: readonly Tempo[], start: number, end: number): Span {
  let first = barAt(tempos, start + EARLY);
  const [opening = []] = bars(tempos, first, 1);
  const beat = opening.findLastIndex((time) => time <= start + EARLY);
  // Si recién entra en la segunda mitad, es el envión del compás que viene.
  const pickup = beat > 0 && beat >= opening.length / 2 ? opening.length - beat : 0;
  if (pickup > 0) first++;
  const last = barAt(tempos, end - LATE);
  return { first, bars: Math.max(1, last - first + 1), pickup };
}

/** Compases que se sienten de a tres corcheas: 6/8, 9/8 y 12/8. */
export const inThrees = ({ beatsPerBar, beatUnit }: Pick<Tempo, "beatsPerBar" | "beatUnit">) =>
  beatUnit === 8 && beatsPerBar % 3 === 0 && beatsPerBar > 3;

/** El tempo como lo marcaría alguien con el pie. */
export const pulse = (tempo: Tempo) => (inThrees(tempo) ? (tempo.bpm * 2) / 3 : tempo.bpm);

/** El tramo que más dura: es el que se nombra. */
export function mainTempo(tempos: readonly Tempo[]): Tempo | undefined {
  const lasts = (tempo: Tempo) => tempo.bars * barLength(tempo);
  return tempos.reduce<Tempo | undefined>(
    (longest, tempo) => (longest && lasts(longest) >= lasts(tempo) ? longest : tempo),
    undefined,
  );
}

/** Los tempos que puede tener una canción. Fuera de eso es un error. */
const SLOWEST = 30;
const FASTEST = 300;

/** Al doble o a la mitad: es en lo que más se confunde quien cuenta golpes. */
export function scaled(tempos: readonly Tempo[], factor: 2 | 0.5): readonly Tempo[] {
  const next = tempos.map((tempo) => ({
    ...tempo,
    bpm: tempo.bpm * factor,
    endBpm: tempo.endBpm && tempo.endBpm * factor,
    bars: Math.ceil(tempo.bars * factor),
  }));
  return next.every((tempo) => pulse(tempo) >= SLOWEST && pulse(tempo) <= FASTEST) ? next : tempos;
}

/** El uno es otro golpe. */
export const turned = (tempos: readonly Tempo[], beats: number): readonly Tempo[] =>
  tempos.map((tempo) => ({ ...tempo, start: tempo.start + beats * beatLength(tempo) }));

/** Todo un poquito antes o después. */
export const nudged = (tempos: readonly Tempo[], seconds: number): readonly Tempo[] =>
  tempos.map((tempo) => ({ ...tempo, start: tempo.start + seconds }));

/** Otro compás, con el mismo pulso. */
export const metered = (
  tempos: readonly Tempo[],
  beatsPerBar: number,
  beatUnit: number,
): readonly Tempo[] =>
  tempos.map((tempo) => {
    const next = { ...tempo, beatsPerBar, beatUnit };
    const change = (inThrees(next) ? 1.5 : 1) / (inThrees(tempo) ? 1.5 : 1);
    next.bpm = tempo.bpm * change;
    next.endBpm = tempo.endBpm && tempo.endBpm * change;
    next.bars = Math.max(1, Math.ceil((tempo.bars * barLength(tempo)) / barLength(next) - 1e-6));
    return next;
  });

/** Cuánto le puede errar al tempo alguien que marca con el dedo, y a un golpe, en partes de un golpe. */
const LOOSE = 0.04;
const OFF_BEAT = 0.3;

/**
 * Quien marca con el dedo sabe cuál es el pulso y dónde está el uno, pero no es exacto. Si lo que ya se
 * midió va a ese pulso, al doble o a la mitad, vale lo medido, acomodado a lo que marcó. Si es otra cosa,
 * no hay nada que aprovechar.
 */
export function agreed(hand: Tempo, measured: readonly Tempo[]): readonly Tempo[] | null {
  const near = [measured, scaled(measured, 2), scaled(measured, 0.5)].find((tempos) => {
    const here = tempos.findLast(({ start }) => start <= hand.start) ?? tempos[0];
    return here && Math.abs(pulse(here) / pulse(hand) - 1) < LOOSE;
  });
  if (!near) return null;
  const [beats = [], next = []] = bars(near, barAt(near, hand.start), 2);
  const all = [...beats, ...next];
  const distances = all.map((time) => Math.abs(time - hand.start));
  const nearest = distances.indexOf(Math.min(...distances));
  const placed = turned(near, nearest % beats.length);
  const away = hand.start - (all[nearest] as number);
  // Lo medido puede ir justo en los contratiempos: ahí manda el dedo.
  return Math.abs(away) < OFF_BEAT * beatLength(hand) ? placed : nudged(placed, away);
}

function straight(taps: readonly number[]) {
  const middle = (taps.length - 1) / 2;
  const mean = taps.reduce((sum, tap) => sum + tap, 0) / taps.length;
  const slope =
    taps.reduce((sum, tap, n) => sum + (n - middle) * (tap - mean), 0) /
    taps.reduce((sum, _, n) => sum + (n - middle) ** 2, 0);
  return { slope, middle, mean };
}

/** Un pulso que se pueda tocar, sin decimales. */
export const steady = (pulse: number) => Math.min(FASTEST, Math.max(SLOWEST, Math.round(pulse)));

/** El pulso que alguien marca sin ninguna canción abajo. No hace falta que sea tan exacto. */
export const marked = (taps: readonly number[]): number | null =>
  taps.length < 4 ? null : steady(60 / straight(taps).slope);

/** Menos golpes que estos no alcanzan para saber el tempo. */
export const FEWEST_TAPS = 8;

/**
 * El tempo de alguien que marca con el dedo mientras escucha, golpe por golpe y desde un uno. Nadie es
 * exacto: vale la recta que pasa más cerca de todos.
 */
export function tapped(taps: readonly number[], like: Tempo): Tempo | null {
  if (taps.length < FEWEST_TAPS) return null;
  const { slope, middle, mean } = straight(taps);
  // Marcó el pulso, que en un 6/8 son tres corcheas.
  const exact = (inThrees(like) ? 1.5 : 1) * (60 / slope);
  const close = Math.round(exact * 2) / 2;
  const bpm = Math.abs(close - exact) < 0.4 ? close : Math.round(exact * 100) / 100;
  if (!(bpm >= SLOWEST && bpm <= FASTEST)) return null;
  const beat = (inThrees(like) ? 1.5 : 1) * (60 / bpm);
  return { ...like, bpm, endBpm: undefined, start: mean - middle * beat, bars: 1 };
}
