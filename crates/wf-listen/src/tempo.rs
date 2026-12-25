//! El tempo de una canción que no trae click, por lo que toca la banda.
//!
//! Se mira cuánto cambia el sonido a cada momento, y cada cuánto se repiten esos cambios. Una canción grabada con
//! click va siempre al mismo tempo, y eso permite conocerlo con mucha precisión: un error chiquito, al final de la
//! canción se nota.

use std::f64::consts::TAU;

use crate::bars::{segments, Bar, Meter};
use crate::spectrum::{bands, Spectrum};
use crate::Pulse;

/// Golpes por minuto que se buscan, y el más común.
const SLOWEST: f64 = 48.0;
const FASTEST: f64 = 200.0;
const COMMON: f64 = 95.0;
/// Cuánto después de que empieza un sonido se ve el cambio, en segundos.
const LATE: f64 = 0.0055;
/// Un cambio más chico que este no es de nadie que toque.
const STILL: f64 = 0.3;
/// Hasta qué altura se busca el bajo, en hertz.
const LOW: f32 = 160.0;
/// Con menos coincidencia que esta, no hay un pulso.
const FEEBLE: f64 = 0.1;

pub fn listen(sound: &[f32], rate: u32) -> Pulse {
    let nothing = Pulse { segments: Vec::new(), beat_count: 0, downbeat_known: false };
    let changes = Changes::new(sound, rate);
    let Some((beat, strength)) = changes.pace() else { return nothing };
    let beats = changes.beats(beat);
    if strength < FEEBLE || beats.len() < 8 {
        return nothing;
    }
    let Some(found) = counted(&changes, &Chords::new(sound, rate), &beats) else { return nothing };
    let ones = found.ones(&beats);
    let bars: Vec<Bar> = ones
        .windows(2)
        .map(|two| Bar { start: two[0], end: two[1], meter: found.way.meter })
        .collect();
    let beat_count = bars.len() * found.way.meter.beats as usize;
    Pulse { segments: segments(&bars, LOOSE), beat_count, downbeat_known: false }
}

/// Una manera de contar la canción: en qué lugares del compás se espera que pase algo. El compás se divide en
/// semicorcheas.
struct Way {
    meter: Meter,
    slots: usize,
    /// Cada cuántos lugares cae un golpe, y cada cuántos una parte del golpe.
    beat: usize,
    part: usize,
    /// Cuántas veces por minuto cae el golpe en la canción más común de estas.
    common: f64,
    /// Cuánto se usa.
    used: f64,
}

const WAYS: [Way; 3] = [
    Way {
        meter: Meter { beats: 4, unit: 4 },
        slots: 16,
        beat: 4,
        part: 2,
        common: COMMON,
        used: 0.0,
    },
    Way {
        meter: Meter { beats: 3, unit: 4 },
        slots: 12,
        beat: 4,
        part: 2,
        common: COMMON,
        used: -0.25,
    },
    Way {
        meter: Meter { beats: 6, unit: 8 },
        slots: 12,
        beat: 6,
        part: 2,
        common: 60.0,
        used: -0.15,
    },
];
/// Cuántos golpes de los que se siguieron puede durar un compás.
const LENGTHS: [f64; 13] =
    [1.0, 4.0 / 3.0, 1.5, 2.0, 8.0 / 3.0, 3.0, 4.0, 16.0 / 3.0, 6.0, 8.0, 12.0, 16.0, 24.0];
/// Y en segundos.
const SHORTEST: f64 = 1.1;
const LONGEST: f64 = 6.0;

struct Found {
    way: &'static Way,
    /// Cuántos golpes de los seguidos dura el compás, y en cuál empieza el primero.
    long: f64,
    first: f64,
}

impl Found {
    /// Cuándo empieza cada compás.
    fn ones(&self, beats: &[f64]) -> Vec<f64> {
        let mut all = Vec::new();
        let mut place = self.first;
        while place <= (beats.len() - 1) as f64 {
            all.push(when(beats, place));
            place += self.long;
        }
        all
    }
}

/// En qué segundo cae un lugar que está entre dos golpes.
fn when(beats: &[f64], place: f64) -> f64 {
    let index = (place.max(0.0) as usize).min(beats.len() - 2);
    beats[index] + (place - index as f64) * (beats[index + 1] - beats[index])
}

/// Prueba todas las maneras de contarla y se queda con la que mejor explica lo que se escucha.
fn counted(changes: &Changes, chords: &Chords, beats: &[f64]) -> Option<Found> {
    let usual = (beats[beats.len() - 1] - beats[0]) / (beats.len() - 1) as f64;
    let mut best: Option<(f64, Found)> = None;
    for way in &WAYS {
        for long in LENGTHS {
            let lasts = long * usual;
            let count = ((beats.len() - 1) as f64 / long) as usize;
            if !(SHORTEST..LONGEST).contains(&lasts) || count < 2 {
                continue;
            }
            // Qué pasa en promedio en cada lugar del compás.
            let slots = way.slots;
            let mut all = vec![0.0; slots];
            let mut low = vec![0.0; slots];
            let mut moved = vec![0.0; slots];
            for slot in 0..count * slots {
                let time = when(beats, slot as f64 * long / slots as f64);
                all[slot % slots] += changes.all.at(time) / count as f64;
                low[slot % slots] += changes.low.at(time) / count as f64;
                moved[slot % slots] += chords.moved.at(time) / count as f64;
            }
            let pace = 60.0 / (lasts * way.beat as f64 / slots as f64);
            let rare = 0.5 * ((pace / way.common).log2() / 0.5).powi(2);
            // Lo que suena donde esta manera no espera nada: los tercios de un golpe que se divide en dos, o la mitad
            // de uno que se divide en tres.
            let beats_in = slots / way.beat;
            let odd: &[f64] = if way.beat == 6 { &[0.5] } else { &[1.0 / 3.0, 2.0 / 3.0] };
            let foreign = |first: usize| {
                let mut sum = 0.0;
                for beat in 0..count * beats_in {
                    for part in odd {
                        let slot = first as f64 + (beat as f64 + part) * way.beat as f64;
                        sum += changes.all.at(when(beats, slot * long / slots as f64));
                    }
                }
                sum / (count * beats_in * odd.len()) as f64
            };
            let foreign: Vec<f64> = (0..way.beat).map(foreign).collect();
            for first in 0..slots {
                // Cuánto más pasa donde se lo espera que en el resto.
                let on = |heard: &[f64], every: usize, but: usize| {
                    let (mut inside, mut outside) = ((0.0, 0.0), (0.0, 0.0));
                    for slot in 0..slots {
                        if but > 0 && slot % but == 0 {
                            continue;
                        }
                        let side = if slot % every == 0 { &mut inside } else { &mut outside };
                        side.0 += heard[(slot + first) % slots];
                        side.1 += 1.0;
                    }
                    inside.0 / f64::max(inside.1, 1.0) - outside.0 / f64::max(outside.1, 1.0)
                };
                let score = on(&all, way.beat, 0)
                    + 0.7 * on(&all, way.part, way.beat)
                    + 0.5 * on(&low, slots, 0)
                    + 0.8 * on(&moved, slots, 0)
                    - 0.7 * foreign[first % way.beat].max(0.0)
                    - 0.8 * rare
                    + way.used;
                if best.as_ref().is_none_or(|(most, _)| score > *most) {
                    let first = first as f64 * long / slots as f64;
                    best = Some((score, Found { way, long, first }));
                }
            }
        }
    }
    best.map(|(_, found)| found)
}

/// Lo que puede errar un compás escuchado así sin que haya cambiado el tempo, en segundos.
const LOOSE: f64 = 0.03;

/// Algo que se mide a cada momento de la canción.
struct Curve {
    /// Cuántas veces por segundo.
    rate: f64,
    values: Vec<f64>,
}

impl Curve {
    /// En una escala que permite compararla con otras: cuánto se aparta de lo de siempre.
    fn new(rate: f64, mut values: Vec<f64>) -> Self {
        let count = values.len().max(1) as f64;
        let mean = values.iter().sum::<f64>() / count;
        let spread = (values.iter().map(|one| (one - mean).powi(2)).sum::<f64>() / count).sqrt();
        values.iter_mut().for_each(|one| *one = ((*one - mean) / spread.max(1e-9)).min(5.0));
        Self { rate, values }
    }

    /// Lo más alto que llega cerca de ese segundo.
    fn at(&self, time: f64) -> f64 {
        let middle = (time * self.rate).round() as isize;
        let around = (0.02 * self.rate).round() as isize;
        let near = (middle - around..=middle + around)
            .filter_map(|n| self.values.get(usize::try_from(n).ok()?));
        near.fold(None, |most: Option<f64>, one| Some(most.map_or(*one, |most| most.max(*one))))
            .unwrap_or(0.0)
    }
}

/// Cuánto cambia el sonido, a cada momento.
struct Changes {
    /// Cuántas veces por segundo se mira.
    rate: f64,
    /// Sin comparar con nada, para buscar el pulso.
    raw: Vec<f64>,
    /// En todo el sonido, y solo en lo grave.
    all: Curve,
    low: Curve,
}

impl Changes {
    fn new(sound: &[f32], rate: u32) -> Self {
        const BANDS: usize = 24;
        let step = (rate as usize / 100).max(1);
        let long = 4 * step;
        let size = (2 * long).next_power_of_two();
        let mut spectrum = Spectrum::new(long, size);
        let edges = bands(BANDS, (40.0, (0.45 * rate as f32).min(5000.0)), rate, size);
        let deep = (LOW * size as f32 / rate as f32) as usize;
        let mut power = Vec::new();
        let mut levels: Vec<[f32; BANDS]> = Vec::with_capacity(sound.len() / step + 1);
        for from in (0..sound.len()).step_by(step) {
            // Se lo cuenta en el medio de lo que se mira.
            spectrum.power(sound, from as isize - long as isize / 2, &mut power);
            let mut level = [0.0; BANDS];
            for (band, cell) in level.iter_mut().enumerate() {
                let end = edges[band + 1].min(power.len());
                *cell = power[edges[band].min(end)..end].iter().sum::<f32>();
            }
            levels.push(level);
        }
        let mean = levels.iter().flatten().sum::<f32>() / (levels.len() * BANDS).max(1) as f32;
        for cell in levels.iter_mut().flatten() {
            *cell = (1.0 + 30.0 * *cell / mean.max(1e-12)).ln();
        }
        let deep = edges.iter().filter(|edge| **edge <= deep).count().max(1);
        let rise = |range: std::ops::Range<usize>| -> Vec<f64> {
            let raw: Vec<f64> = (0..levels.len())
                .map(|now| {
                    let before = &levels[now.saturating_sub(2)][range.clone()];
                    let rises = levels[now][range.clone()]
                        .iter()
                        .zip(before)
                        .map(|(a, b)| (a - b).max(0.0));
                    let sum = f64::from(rises.sum::<f32>());
                    // Una nota tenida tiembla un poco. Ampliado, ese temblor parecería un pulso.
                    if sum < STILL {
                        0.0
                    } else {
                        sum
                    }
                })
                .collect();
            flattened(&raw)
        };
        let rate = f64::from(rate) / step as f64;
        let raw = rise(0..BANDS);
        let (all, low) = (Curve::new(rate, raw.clone()), Curve::new(rate, rise(0..deep)));
        Self { rate, raw, all, low }
    }

    /// Cuánto dura un golpe, y qué tan claro está.
    fn pace(&self) -> Option<(f64, f64)> {
        let window = (12.0 * self.rate) as usize;
        let longest = (4.2 * 60.0 / SLOWEST * self.rate) as usize;
        if self.raw.len() < window {
            return None;
        }
        // Cuánto se parece cada pedazo a sí mismo un rato después.
        let mut echo = vec![0.0; longest + 2];
        let mut pieces = 0.0;
        for piece in self.raw.windows(window + longest).step_by(window / 2) {
            let energy: f64 = piece[..window].iter().map(|x| x * x).sum();
            if energy <= 0.0 {
                continue;
            }
            for (lag, cell) in echo.iter_mut().enumerate().take(longest) {
                *cell += (0..window).map(|n| piece[n] * piece[n + lag]).sum::<f64>() / energy;
            }
            pieces += 1.0;
        }
        if pieces == 0.0 {
            return None;
        }
        echo.iter_mut().for_each(|cell| *cell /= pieces);
        let at = |lag: f64| {
            let (n, part) = (lag as usize, lag.fract());
            if n + 1 >= echo.len() {
                0.0
            } else {
                echo[n] * (1.0 - part) + echo[n + 1] * part
            }
        };
        let near = |lag: f64| [-1.0, 0.0, 1.0].iter().map(|off| at(lag + off)).fold(0.0, f64::max);
        let mut best = (0.0, 0.0, 0.0);
        let mut bpm = SLOWEST;
        while bpm <= FASTEST {
            let beat = 60.0 / bpm * self.rate;
            // Un pulso se repite a uno, a dos y a cuatro golpes. Lo que cae entre dos golpes vale menos.
            let clear = (near(beat) + near(2.0 * beat) + near(4.0 * beat)) / 3.0;
            let prior = (-0.5 * ((bpm / COMMON).log2() / 0.55).powi(2)).exp();
            let between = near(0.5 * beat).max(near(beat / 3.0));
            let score = (clear - 0.1 * (between - clear).max(0.0)) * prior;
            if score > best.0 {
                best = (score, beat / self.rate, clear);
            }
            bpm *= 1.004;
        }
        (best.0 > 0.0).then_some((best.1, best.2))
    }

    /// Cuándo cae cada golpe.
    fn beats(&self, near: f64) -> Vec<f64> {
        let (beat, start) = self.steady(near);
        let lasts = self.raw.len() as f64 / self.rate;
        let count = ((lasts - start) / beat).floor() as usize + 1;
        if self.holds(beat) {
            (0..count).map(|n| start + beat * n as f64).collect()
        } else {
            // De a pasos cortos se la sigue mejor, si no son tan cortos que se confunden.
            let parts = self.clearest(near).0;
            self.followed(if near / parts > 0.2 { near / parts } else { near })
        }
    }

    /// Cuánto coinciden los cambios con un pulso de esa duración, y en qué punto cae.
    fn turn(&self, beat: f64, from: usize, to: usize) -> (f64, f64) {
        let speed = TAU / (beat * self.rate);
        let (step_y, step_x) = speed.sin_cos();
        let (mut x, mut y) = (0.0, 0.0);
        for (n, piece) in self.raw[from..to].chunks(256).enumerate() {
            // Girar un poco cada vez es mucho más rápido que calcular cada ángulo. Cada tanto, se empieza de nuevo.
            let (mut sin, mut cos) = (speed * (from + 256 * n) as f64).sin_cos();
            for change in piece {
                x += change * cos;
                y += change * sin;
                (cos, sin) = (cos * step_x - sin * step_y, sin * step_x + cos * step_y);
            }
        }
        (x.hypot(y), y.atan2(x))
    }

    /// El tempo exacto, si es el mismo en toda la canción, y cuándo cae el primer golpe.
    fn steady(&self, near: f64) -> (f64, f64) {
        let lasts = self.raw.len() as f64 / self.rate;
        // Con lo que se marca más se lo conoce mejor.
        let parts = self.clearest(near).0;
        let count = |beat: f64| self.turn(beat / parts, 0, self.raw.len()).0;
        let (mut best, mut most) = (near, 0.0);
        // Un paso corre el final de la canción un octavo de lo que se marca.
        let mut step = near * near / lasts / 8.0 / parts;
        let mut beat = 0.97 * near;
        while beat < 1.03 * near {
            let here = count(beat);
            if here > most {
                (best, most) = (beat, here);
            }
            beat += step;
        }
        for _ in 0..8 {
            step /= 2.0;
            for beat in [best - step, best + step] {
                let here = count(beat);
                if here > most {
                    (best, most) = (beat, here);
                }
            }
        }
        let start = (self.phase(best) / TAU).rem_euclid(1.0) * best;
        (best, start)
    }

    /// En qué punto del golpe caen los cambios. Las corcheas a contratiempo no lo corren.
    fn phase(&self, beat: f64) -> f64 {
        const PARTS: usize = 48;
        let mut heap = [0.0; PARTS];
        for (n, change) in self.raw.iter().enumerate() {
            let place = (n as f64 / self.rate / beat).fract() * PARTS as f64;
            heap[place as usize % PARTS] += change;
        }
        let around = |n: usize| {
            [(PARTS - 1, 0.6), (0, 1.0), (1, 0.6)]
                .iter()
                .map(|(off, w)| heap[(n + off) % PARTS] * w)
                .sum::<f64>()
        };
        let top = (0..PARTS).max_by(|a, b| around(*a).total_cmp(&around(*b))).unwrap_or(0);
        // El centro de lo que hay alrededor del pico.
        let (mut sum, mut weights) = (0.0, 0.0);
        for off in -2_isize..=2 {
            let weight = heap[(top as isize + off).rem_euclid(PARTS as isize) as usize];
            sum += weight * off as f64;
            weights += weight;
        }
        let place = top as f64 + 0.5 + sum / f64::max(weights, 1e-12);
        // Lo que se mira dura un poco, y el cambio se nota un poco después de que empieza.
        (place / PARTS as f64 - LATE / beat) * TAU
    }

    /// Lo que se marca más puede ser el golpe, su mitad, su tercio o su cuarto. Dice cuál, y cuánto suma en toda la
    /// canción si se lo mira de a pedazos.
    fn clearest(&self, beat: f64) -> (f64, f64) {
        let long = (8.0 * beat * self.rate) as usize;
        let sums = [1.0, 2.0, 3.0, 4.0].map(|parts| {
            let sum: f64 = (0..self.raw.len().saturating_sub(long))
                .step_by(long)
                .map(|from| self.turn(beat / parts, from, from + long).0)
                .sum();
            (parts, sum)
        });
        sums.into_iter().max_by(|a, b| a.1.total_cmp(&b.1)).unwrap_or((1.0, 0.0))
    }

    /// Si ese pulso va con la música de punta a punta, o si la banda se fue corriendo.
    fn holds(&self, beat: f64) -> bool {
        let (parts, apart) = self.clearest(beat);
        self.turn(beat / parts, 0, self.raw.len()).0 > 0.8 * apart
    }

    /// Los golpes, uno por uno, cuando la banda no va siempre igual.
    fn followed(&self, near: f64) -> Vec<f64> {
        let beat = near * self.rate;
        let (shortest, longest) = ((0.6 * beat) as usize, (1.6 * beat) as usize);
        let mean = self.raw.iter().sum::<f64>() / self.raw.len().max(1) as f64;
        let mut score = vec![0.0_f64; self.raw.len()];
        let mut from: Vec<Option<usize>> = vec![None; self.raw.len()];
        for now in 0..self.raw.len() {
            let mut best = (0.0, None);
            for gap in shortest..=longest.min(now) {
                let cost = 80.0 * (gap as f64 / beat).ln().powi(2);
                let reached = score[now - gap] - cost;
                if reached > best.0 {
                    best = (reached, Some(now - gap));
                }
            }
            score[now] = self.raw[now] / mean.max(1e-12) + best.0;
            from[now] = best.1;
        }
        let last = score.len().saturating_sub(longest.max(1));
        let mut now = (last..score.len()).max_by(|a, b| score[*a].total_cmp(&score[*b]));
        let mut beats = Vec::new();
        while let Some(at) = now {
            beats.push((at as f64 / self.rate - LATE).max(0.0));
            now = from[at];
        }
        beats.reverse();
        beats
    }
}

/// Lo que sobresale de lo que hay alrededor.
fn flattened(raw: &[f64]) -> Vec<f64> {
    const AROUND: usize = 40;
    let mut sums = vec![0.0];
    for one in raw {
        sums.push(sums[sums.len() - 1] + one);
    }
    raw.iter()
        .enumerate()
        .map(|(now, one)| {
            let (from, to) = (now.saturating_sub(AROUND), (now + AROUND).min(raw.len()));
            (one - (sums[to] - sums[from]) / (to - from).max(1) as f64).max(0.0)
        })
        .collect()
}

/// Cuándo cambia el acorde.
struct Chords {
    moved: Curve,
}

impl Chords {
    fn new(sound: &[f32], rate: u32) -> Self {
        /// Cuántas veces por segundo se mira, y cuántas de esas dura lo que se compara.
        const OFTEN: usize = 20;
        const AGO: usize = 7;
        let step = rate as usize / OFTEN;
        let size = (AGO * step).next_power_of_two();
        let mut spectrum = Spectrum::new(AGO * step, size);
        let notes: Vec<Option<usize>> = (0..size / 2)
            .map(|n| {
                let hertz = n as f32 * rate as f32 / size as f32;
                let height = 12.0 * (hertz.max(1.0) / 440.0).log2();
                (60.0..1200.0)
                    .contains(&hertz)
                    .then(|| height.round().rem_euclid(12.0) as usize % 12)
            })
            .collect();
        let mut power = Vec::new();
        let chords: Vec<[f32; 12]> = (0..sound.len())
            .step_by(step)
            .map(|from| {
                spectrum.power(sound, from as isize, &mut power);
                let mut chord = [0.0_f32; 12];
                for (power, note) in power.iter().zip(&notes) {
                    if let Some(note) = note {
                        chord[*note] += power.sqrt();
                    }
                }
                let mean = chord.iter().sum::<f32>() / 12.0;
                chord.iter_mut().for_each(|note| *note = (*note - mean).max(0.0));
                let size = chord.iter().map(|note| note * note).sum::<f32>().sqrt().max(1e-9);
                chord.map(|note| note / size)
            })
            .collect();
        // Lo que suena desde acá contra lo que sonaba hasta acá.
        let moved = (0..chords.len())
            .map(|now| {
                let before = &chords[now.saturating_sub(AGO)];
                f64::from(1.0 - chords[now].iter().zip(before).map(|(a, b)| a * b).sum::<f32>())
            })
            .collect();
        Self { moved: Curve::new(OFTEN as f64, moved) }
    }
}

#[cfg(test)]
mod tests {
    use std::f32::consts::TAU;

    use crate::tempo;
    use crate::testing::{Chance, Tape, RATE};

    /// Bombo, redoblante, platillo y un acorde por compás. `slots` son los pedacitos en que se divide un compás, y
    /// `kick` y `snare` en cuáles suenan.
    fn band(bar: f64, slots: usize, (kick, snare): (&[usize], &[usize]), bars: usize) -> Vec<f32> {
        let mut tape = Tape::new(bar * bars as f64 + 0.6);
        let mut chance = Chance(3);
        for n in 0..bars {
            let at = |slot: usize| 0.5 + bar * (n as f64 + slot as f64 / slots as f64);
            for slot in 0..slots {
                tape.add(at(slot), 0.03, |time| 0.1 * (-time * 120.0).exp() * chance.next());
            }
            for slot in kick {
                tape.add(at(*slot), 0.15, |time| {
                    0.6 * (-time * 25.0).exp() * (TAU * 60.0 * time).sin()
                });
            }
            for slot in snare {
                tape.add(at(*slot), 0.12, |time| 0.4 * (-time * 30.0).exp() * chance.next());
            }
            let root = [131.0, 196.0, 220.0, 175.0][n % 4];
            for up in [1.0, 1.26, 1.5] {
                tape.add(at(0), bar, |time| 0.06 * (-time).exp() * (TAU * root * up * time).sin());
            }
        }
        tape.0
    }

    #[test]
    fn hears_the_band() {
        const FOUR: (&[usize], &[usize]) = (&[0, 5], &[2, 6]);
        const THREE: (&[usize], &[usize]) = (&[0], &[2, 4]);
        const SIX: (&[usize], &[usize]) = (&[0], &[3]);
        for (bpm, beats, unit, slots, drums) in [
            (72.0, 4, 4, 8, FOUR),
            (103.0, 4, 4, 8, FOUR),
            (128.0, 4, 4, 8, FOUR),
            (90.0, 3, 4, 6, THREE),
            (87.0, 6, 8, 6, SIX),
        ] {
            let bar = 60.0 / bpm * f64::from(beats) * 4.0 / f64::from(unit);
            let heard = tempo(&band(bar, slots, drums, 24), RATE);
            let [only] = &heard.segments[..] else { panic!("{bpm}: {:?}", heard.segments) };
            assert_eq!((only.bpm, only.beats_per_bar, only.beat_unit), (bpm, beats, unit));
            let off = (only.start_seconds - 0.5) / bar;
            assert!((off - off.round()).abs() * bar < 0.015, "{bpm}: {off}");
            assert!(heard.beat_count > 60 && !heard.downbeat_known);
        }
    }

    #[test]
    fn a_held_note_has_no_pulse() {
        let mut tape = Tape::new(40.0);
        tape.add(0.0, 40.0, |time| 0.2 * (TAU * 220.0 * time).sin());
        assert_eq!(tempo(&tape.0, RATE).beat_count, 0);
        assert_eq!(tempo(&[], RATE).beat_count, 0);
        assert_eq!(tempo(&vec![0.0; 300_000], RATE).beat_count, 0);
    }
}
