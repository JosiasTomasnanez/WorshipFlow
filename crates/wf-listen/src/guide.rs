//! Qué va diciendo la voz guía. No se entienden las palabras: se sabe cuándo habla y qué frases son la misma.
//! Con una que alguien reconozca, quedan reconocidas todas las que suenan igual.

use serde::Serialize;

use crate::spectrum::{bands, Spectrum};

/// Una frase de la voz guía.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Announcement {
    pub start_seconds: f64,
    pub end_seconds: f64,
    /// Las que dicen lo mismo tienen el mismo número.
    pub group: usize,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Guide {
    pub announcements: Vec<Announcement>,
}

/// Un silencio más corto que esto está adentro de una palabra.
const PAUSE: f64 = 0.2;
/// Algo más corto no es una palabra: es el click, que se filtró.
const SHORTEST: f64 = 0.12;
/// Lo que está tanto más abajo que la voz es ruido. Una palabra termina mucho más bajo de lo que empieza.
const FAINT: f32 = 0.05;
/// Cada cuánto se mira, en segundos.
const STEP: f64 = 0.01;

/// Todo lo que dice, en orden. `hidden` son los momentos tapados por otra cosa, desde y hasta qué segundo.
pub fn listen(sound: &[f32], rate: u32, hidden: &[(f64, f64)]) -> Guide {
    let voice = Voice::new(sound, rate, hidden);
    let phrases = voice.phrases();
    let words: Vec<Vec<Frame>> =
        phrases.iter().map(|&(from, to)| voice.word(sound, from, to)).collect();
    let groups = grouped(&words);
    let announcements = phrases
        .iter()
        .zip(groups)
        .map(|(&(from, to), group)| Announcement {
            start_seconds: from as f64 * STEP,
            end_seconds: to as f64 * STEP,
            group,
        })
        .collect();
    Guide { announcements }
}

const BANDS: usize = 18;
type Frame = [f32; BANDS];

struct Voice {
    rate: u32,
    step: usize,
    /// Qué tan fuerte suena cada pedacito. `None` si hay algo encima.
    levels: Vec<Option<f32>>,
    floor: f32,
    /// Cómo suena cuando nadie habla.
    noise: Frame,
}

impl Voice {
    fn new(sound: &[f32], rate: u32, hidden: &[(f64, f64)]) -> Self {
        let step = (f64::from(rate) * STEP) as usize;
        let mut levels: Vec<Option<f32>> = sound
            .chunks(step)
            .map(|piece| {
                Some((piece.iter().map(|x| x * x).sum::<f32>() / piece.len() as f32).sqrt())
            })
            .collect();
        for (from, to) in hidden {
            let (from, to) = ((from / STEP) as usize, (to / STEP).ceil() as usize);
            let end = to.min(levels.len());
            if from < end {
                levels[from..end].fill(None);
            }
        }
        let mut heard: Vec<f32> = levels.iter().flatten().copied().collect();
        heard.sort_by(f32::total_cmp);
        // Una guía calla casi todo el tiempo. Lo más fuerte es la voz, y lo del medio es el ruido.
        let place =
            |part: f64| heard.get((heard.len() as f64 * part) as usize).copied().unwrap_or(0.0);
        let (noise, loud) = (place(0.3), place(0.985));
        let floor = (FAINT * loud).max(3.0 * noise).min(0.4 * loud).max(1e-4);
        let mut voice = Self { rate, step, levels, floor, noise: [0.0; BANDS] };
        let quiet: Vec<usize> = (1..voice.levels.len().max(1) - 1)
            .filter(|now| {
                let around = &voice.levels[now - 1..=now + 1];
                around.iter().all(|level| level.is_some_and(|level| level < 0.6 * voice.floor))
            })
            .collect();
        let some = voice.frames(sound, quiet.iter().copied().step_by(quiet.len() / 60 + 1));
        for (band, cell) in voice.noise.iter_mut().enumerate() {
            let mut all: Vec<f32> = some.iter().map(|frame| frame[band]).collect();
            all.sort_by(f32::total_cmp);
            *cell = all.get(all.len() * 3 / 4).copied().unwrap_or(0.0);
        }
        voice
    }

    /// Desde y hasta qué pedacito habla.
    fn phrases(&self) -> Vec<(usize, usize)> {
        let mut found: Vec<(usize, usize)> = Vec::new();
        for (now, level) in self.levels.iter().enumerate() {
            if level.is_none_or(|level| level < self.floor) {
                continue;
            }
            match found.last_mut() {
                Some(last) if ((now - last.1) as f64) * STEP < PAUSE => last.1 = now + 1,
                _ => found.push((now, now + 1)),
            }
        }
        // Lo que está tapado no cuenta como hablado.
        let spoken = |&(from, to): &(usize, usize)| {
            let loud = self.levels[from..to]
                .iter()
                .flatten()
                .filter(|level| **level >= self.floor)
                .count();
            loud as f64 * STEP >= SHORTEST * 0.75 && (to - from) as f64 * STEP >= SHORTEST
        };
        found.retain(spoken);
        found
    }

    /// Cuánto suena en cada banda, en esos pedacitos.
    fn frames(&self, sound: &[f32], which: impl Iterator<Item = usize>) -> Vec<Frame> {
        let long = 2 * self.step + self.step / 2;
        let size = long.next_power_of_two();
        let mut spectrum = Spectrum::new(long, size);
        let edges = bands(BANDS, (150.0, (0.45 * self.rate as f32).min(6500.0)), self.rate, size);
        let mut power = Vec::new();
        which
            .map(|now| {
                let from = (now * self.step) as isize - self.step as isize / 2;
                spectrum.power(sound, from, &mut power);
                let mut frame = [0.0; BANDS];
                for (band, cell) in frame.iter_mut().enumerate() {
                    let end = edges[band + 1].min(power.len());
                    *cell = power[edges[band].min(end)..end].iter().sum::<f32>();
                }
                frame
            })
            .collect()
    }

    /// Cómo suena una palabra, de a pedacitos. Sin lo fuerte que se la diga: eso cambia cada vez.
    fn word(&self, sound: &[f32], from: usize, to: usize) -> Vec<Frame> {
        let heard = (from..to).filter(|now| self.levels[*now].is_some());
        let mut frames = self.frames(sound, heard);
        let top = frames.iter().flatten().fold(1e-12_f32, |a, b| a.max(*b));
        for frame in &mut frames {
            for (cell, noise) in frame.iter_mut().zip(&self.noise) {
                // Más abajo no se distingue del ruido.
                *cell = 10.0 * (cell.max(3.0 * noise).max(1e-4 * top) / top).log10();
            }
        }
        // Lo que tienen en común todos los pedacitos es más de la voz y del micrófono que de la palabra.
        let count = frames.len().max(1) as f32;
        for band in 0..BANDS {
            let mean = frames.iter().map(|frame| frame[band]).sum::<f32>() / count;
            frames.iter_mut().for_each(|frame| frame[band] -= 0.8 * mean);
        }
        frames
    }
}

/// Cuánto se diferencian dos palabras, estirándolas para que coincidan. En decibeles, más o menos.
fn difference(one: &[Frame], other: &[Frame]) -> f32 {
    let (long, short) = if one.len() >= other.len() { (one, other) } else { (other, one) };
    if short.is_empty() || long.len() > 2 * short.len() + 10 {
        return f32::INFINITY;
    }
    // Solo cerca de la diagonal: la misma palabra no se dice al doble de velocidad.
    let around = (long.len() / 6).max(8) as isize;
    let far = f32::INFINITY;
    let columns = short.len();
    // Lo que cuesta llegar a cada lugar, lo que difiere ahí y de dónde se vino.
    let mut cells = vec![(far, 0.0_f32, 0_u8); (long.len() + 1) * (columns + 1)];
    cells[0].0 = 0.0;
    let place = |row: usize, column: usize| row * (columns + 1) + column;
    for (row, frame) in long.iter().enumerate() {
        let middle = (row * columns / long.len()) as isize;
        let from = (middle - around).max(0) as usize;
        let to = ((middle + around + 1) as usize).min(columns);
        for column in from..to {
            let apart: f32 = frame.iter().zip(&short[column]).map(|(a, b)| (a - b).powi(2)).sum();
            let apart = (apart / BANDS as f32).sqrt();
            // Quedarse en el lugar cuesta un poco más, para que no se estire de más.
            let ways = [
                (cells[place(row, column)].0, 0),
                (cells[place(row, column + 1)].0 + 0.5, 1),
                (cells[place(row + 1, column)].0 + 0.5, 2),
            ];
            let (cost, way) =
                ways.into_iter().min_by(|a, b| a.0.total_cmp(&b.0)).unwrap_or((far, 0));
            cells[place(row + 1, column + 1)] = (cost + apart, apart, way);
        }
    }
    let (mut row, mut column) = (long.len(), columns);
    if !cells[place(row, column)].0.is_finite() {
        return far;
    }
    let mut path = Vec::with_capacity(row + column);
    while row > 0 && column > 0 {
        let (_, apart, way) = cells[place(row, column)];
        path.push(apart);
        row -= usize::from(way != 2);
        column -= usize::from(way != 1);
    }
    let mean = |some: &[f32]| some.iter().sum::<f32>() / some.len().max(1) as f32;
    // «Verso uno» y «verso dos» empiezan igual: vale también el pedazo en que más difieren.
    let worst = path.windows(PIECE.min(path.len())).map(mean).fold(0.0, f32::max);
    f32::midpoint(mean(&path), worst)
}

/// Lo que dura una sílaba corta, en pedacitos.
const PIECE: usize = 10;
/// Hasta acá, en decibeles, puede ser la misma palabra dicha por la misma voz.
const SAME: f32 = 7.5;
/// Y con menos que esto lo es, aunque las demás se parezcan todavía más.
const ALIKE: f32 = 2.5;

/// Cuánto pueden diferir dos veces de la misma palabra en esta guía. Lo dice la cuenta, que repite siempre los
/// mismos números: una guía hecha con grabaciones los repite idénticos, y una persona no.
fn tolerance(apart: &[Vec<f32>]) -> f32 {
    let mut nearest: Vec<f32> = apart
        .iter()
        .enumerate()
        .map(|(one, row)| {
            let others = row.iter().enumerate().filter(|(other, _)| *other != one);
            others.fold(f32::INFINITY, |least, (_, far)| least.min(*far))
        })
        .collect();
    nearest.sort_by(f32::total_cmp);
    let usual = nearest.get(nearest.len() / 2).copied().unwrap_or(0.0);
    (1.8 * usual + 1.0).clamp(ALIKE, SAME)
}

/// Un número para cada palabra: el mismo para las que suenan igual.
fn grouped(words: &[Vec<Frame>]) -> Vec<usize> {
    let count = words.len();
    let mut apart = vec![vec![0.0_f32; count]; count];
    for one in 0..count {
        for other in 0..one {
            let far = difference(&words[one], &words[other]);
            apart[one][other] = far;
            apart[other][one] = far;
        }
    }
    let same = tolerance(&apart);
    // Se van juntando las dos más parecidas, mientras en promedio lo sean.
    let mut groups: Vec<Vec<usize>> = (0..count).map(|n| vec![n]).collect();
    loop {
        let mut best = (same, 0, 0);
        for one in 0..groups.len() {
            for other in 0..one {
                let sum: f32 = groups[one]
                    .iter()
                    .flat_map(|a| groups[other].iter().map(|b| apart[*a][*b]))
                    .sum();
                let mean = sum / (groups[one].len() * groups[other].len()) as f32;
                if mean < best.0 {
                    best = (mean, one, other);
                }
            }
        }
        if best.1 == best.2 {
            break;
        }
        let joined = groups.remove(best.1);
        groups[best.2].extend(joined);
    }
    // En el orden en que se las oye por primera vez.
    groups.sort_by_key(|group| group.iter().min().copied());
    let mut found = vec![0; count];
    for (number, group) in groups.iter().enumerate() {
        for word in group {
            found[*word] = number;
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use crate::guides;
    use crate::testing::{Tape, CHORUS, FOUR, RATE, THREE, TWO, VERSE};

    /// Verso, coro, verso, coro, coro: cada uno con su cuenta. Devuelve también cuándo se dice cada nombre.
    fn song(beat: f64, loud: impl Fn(usize) -> f32) -> (Tape, Vec<f64>) {
        let mut tape = Tape::new(16.0 * beat * 5.0 + 4.0);
        let mut starts = Vec::new();
        for (part, name) in [VERSE, CHORUS, VERSE, CHORUS, CHORUS].into_iter().enumerate() {
            let bar = 1.0 + 16.0 * beat * part as f64;
            starts.push(bar);
            for (n, word) in [name, TWO, THREE, FOUR].into_iter().enumerate() {
                tape.say(bar + beat * n as f64, word, loud(part + n));
            }
        }
        (tape, starts)
    }

    #[test]
    fn the_same_word_is_the_same_group() {
        for hiss in [0.0, 0.005] {
            let (mut tape, starts) = song(0.8, |n| [0.4, 0.3, 0.5][n % 3]);
            tape.hiss(hiss);
            let said = guides(&[], &tape.0, RATE).1.announcements;
            assert_eq!(said.len(), 20, "{said:?}");
            let names: Vec<_> = said.iter().step_by(4).collect();
            for (name, start) in names.iter().zip(starts) {
                assert!(
                    (name.start_seconds - start).abs() < 0.03,
                    "{} {start}",
                    name.start_seconds
                );
                assert!(
                    (name.end_seconds - start - 0.33).abs() < 0.05,
                    "{}",
                    name.end_seconds - start
                );
            }
            let groups: Vec<_> = names.iter().map(|name| name.group).collect();
            assert_eq!((groups[0], groups[1]), (groups[2], groups[3]));
            assert_eq!(groups[3], groups[4]);
            assert_ne!(groups[0], groups[1]);
        }
    }

    #[test]
    fn nobody_speaks() {
        assert!(guides(&[], &[], RATE).1.announcements.is_empty());
        assert!(guides(&[], &vec![0.0; 90_000], RATE).1.announcements.is_empty());
    }
}
