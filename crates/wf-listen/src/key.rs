//! En qué tono está una canción, por las notas que más suenan.
//!
//! Do mayor y la menor usan las mismas notas. Los distingue el bajo: dónde empieza, dónde descansa y, sobre todo,
//! dónde termina.

use serde::Serialize;

use crate::spectrum::Spectrum;

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Key {
    /// Como «D» o «F#m», o `None` si no hay cómo saberlo.
    pub key: Option<&'static str>,
    /// De 0 a 1.
    pub confidence: f32,
    /// El que le sigue. Si hay duda con el relativo, es ese.
    pub alternative: Option<&'static str>,
    /// Puede ser el relativo: tienen las mismas notas.
    pub relative_doubt: bool,
}

const MAJOR: [&str; 12] = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
const MINOR: [&str; 12] =
    ["Cm", "C#m", "Dm", "Ebm", "Em", "Fm", "F#m", "Gm", "G#m", "Am", "Bbm", "Bm"];

/// Los acordes que más se usan en cada modo: a cuántos semitonos del tono, si es menor y cuánto aparece.
const USED: [[(usize, bool, f32); 6]; 2] = [
    [
        (0, false, 0.34),
        (5, false, 0.22),
        (7, false, 0.2),
        (9, true, 0.15),
        (2, true, 0.06),
        (4, true, 0.03),
    ],
    [
        (0, true, 0.34),
        (8, false, 0.2),
        (10, false, 0.18),
        (3, false, 0.12),
        (5, true, 0.1),
        (7, false, 0.06),
    ],
];
/// Una cuerda suena también a sus armónicos: la misma nota, su quinta y su tercera.
const RINGS: [(usize, f32); 3] = [(0, 1.0), (7, 0.25), (4, 0.1)];

type Chroma = [f32; 12];

/// Cuánto se espera que suene cada nota en un tono, contando desde la primera.
fn expected(minor: bool) -> Chroma {
    let mut all = [0.0; 12];
    for (root, small, much) in USED[usize::from(minor)] {
        for note in [root, root + if small { 3 } else { 4 }, root + 7] {
            for (above, part) in RINGS {
                all[(note + above) % 12] += much * part;
            }
        }
    }
    all
}

pub fn listen(sound: &[f32], rate: u32) -> Key {
    let heard = Heard::new(sound, rate);
    if heard.frames.len() < 4 {
        return Key::default();
    }
    let notes = heard.notes(0..heard.frames.len());
    let mut found: Vec<(f32, usize, bool)> = [false, true]
        .into_iter()
        .flat_map(|minor| {
            let expected = expected(minor);
            (0..12).map(move |root| (alike(&notes, &expected, root), root, minor))
        })
        .collect();
    let bass = heard.bass();
    for (score, root, minor) in &mut found {
        *score += bass.weight * bass.rest(*root) - if *minor { 0.02 } else { 0.0 };
    }
    found.sort_by(|a, b| b.0.total_cmp(&a.0));
    let (best, root, minor) = found[0];
    let relative = if minor { (root + 3) % 12 } else { (root + 9) % 12 };
    let twin = found.iter().find(|(_, root, small)| *root == relative && *small != minor);
    let relative_doubt = twin.is_some_and(|(score, _, _)| best - score < DOUBT);
    let other = found.iter().skip(1).find(|(_, root, small)| *root != relative || *small == minor);
    let name = |root: usize, minor: bool| if minor { MINOR[root] } else { MAJOR[root] };
    let next = if relative_doubt { twin } else { found.get(1) };
    Key {
        key: (best > 0.3).then(|| name(root, minor)),
        confidence: other.map_or(0.0, |(score, _, _)| ((best - score) * 4.0).clamp(0.0, 1.0)),
        alternative: next.map(|(_, root, minor)| name(*root, *minor)),
        relative_doubt,
    }
}

/// Con menos diferencia que esto, puede ser cualquiera de los dos.
const DOUBT: f32 = 0.06;

/// Cuánto se parecen, de -1 a 1, si la primera nota fuera `root`.
fn alike(notes: &Chroma, expected: &Chroma, root: usize) -> f32 {
    let mean = |all: &Chroma| all.iter().sum::<f32>() / 12.0;
    let (one, two) = (mean(notes), mean(expected));
    let (mut both, mut first, mut second) = (0.0, 0.0, 0.0);
    for (note, expected) in expected.iter().enumerate() {
        let (a, b) = (notes[(note + root) % 12] - one, expected - two);
        both += a * b;
        first += a * a;
        second += b * b;
    }
    both / (first * second).sqrt().max(1e-9)
}

/// Lo que suena en un momento: a qué altura y con cuánta fuerza, de la más grave a la más aguda.
type Moment = Vec<(f32, f32)>;

struct Heard {
    frames: Vec<Moment>,
    /// Cuánto está corrida la afinación, en semitonos.
    off: f32,
}

/// Do está a tantos semitonos del la de 440.
const C: f32 = 9.0;

impl Heard {
    fn new(sound: &[f32], rate: u32) -> Self {
        let size = (rate as usize * 3 / 4).next_power_of_two();
        let mut spectrum = Spectrum::new(size, size);
        let cell = rate as f32 / size as f32;
        let mut power = Vec::new();
        let mut all: Vec<(f32, Moment)> = Vec::new();
        let mut from = 0;
        while from + size / 2 < sound.len() {
            spectrum.power(sound, from as isize, &mut power);
            let size: Vec<f32> = power.iter().map(|power| power.sqrt()).collect();
            let last = ((2000.0 / cell) as usize).min(size.len() - 2);
            let top = size[1..last].iter().fold(0.0_f32, |a, b| a.max(*b));
            let notes: Moment = ((45.0 / cell) as usize..last)
                .filter(|n| {
                    size[*n] > 0.02 * top && size[*n] > size[n - 1] && size[*n] >= size[n + 1]
                })
                .map(|n| {
                    // El pico está un poco antes o un poco después: lo dicen los de al lado.
                    let [a, b, c] = [size[n - 1], size[n], size[n + 1]].map(|x| x.max(1e-9).ln());
                    let shift = 0.5 * (a - c) / (a - 2.0 * b + c).min(-1e-6);
                    ((n as f32 + shift) * cell, size[n])
                })
                .collect();
            all.push((top, notes));
            from += self::STEP * rate as usize / 1000;
        }
        let mut tops: Vec<f32> = all.iter().map(|(top, _)| *top).collect();
        tops.sort_by(f32::total_cmp);
        let loud = tops.get(tops.len() * 9 / 10).copied().unwrap_or(0.0);
        let frames: Vec<Moment> = all
            .into_iter()
            .filter(|(top, _)| *top > 0.02 * loud && *top > 0.0)
            .map(|(top, notes)| {
                let height = |hertz: f32| C + 12.0 * (hertz / 440.0).log2();
                notes
                    .into_iter()
                    .map(|(hertz, size)| (height(hertz), (size / top).sqrt()))
                    .collect()
            })
            .collect();
        // Una grabación vieja, o hecha con guitarras, puede no estar en 440.
        let (mut x, mut y) = (0.0, 0.0);
        for (height, size) in frames.iter().flatten().filter(|(height, _)| *height > -24.0) {
            let turn = height * std::f32::consts::TAU;
            x += size * turn.cos();
            y += size * turn.sin();
        }
        Self { frames, off: y.atan2(x) / std::f32::consts::TAU }
    }

    fn note(&self, height: f32) -> usize {
        (height - self.off).round().rem_euclid(12.0) as usize % 12
    }

    /// Cuánto suena cada nota. Cada momento vale lo mismo, suene fuerte o suave.
    fn notes(&self, which: std::ops::Range<usize>) -> Chroma {
        let mut all = [0.0; 12];
        for frame in &self.frames[which] {
            let sum: f32 = frame.iter().map(|(_, size)| size).sum();
            for (height, size) in frame {
                all[self.note(*height)] += size / sum.max(1e-9);
            }
        }
        all
    }

    fn bass(&self) -> Bass {
        // Más arriba de un la bajo ya no es el bajo. Si no hay nadie ahí, ese lugar lo ocupa la nota más grave de la
        // guitarra o del piano, que dice menos: puede ser cualquiera del acorde.
        let mut real = 0.0;
        let lowest: Vec<Option<usize>> = self
            .frames
            .iter()
            .map(|frame| {
                let lowest = |top: f32| {
                    let low = frame.iter().filter(move |(height, _)| *height < top);
                    let loudest = low.clone().fold(0.0_f32, |most, (_, size)| most.max(*size));
                    low.clone().find(|(_, size)| *size > 0.6 * loudest)
                };
                let bass = lowest(-15.0);
                real += f32::from(u8::from(bass.is_some()));
                bass.or_else(|| lowest(3.0)).map(|(height, _)| self.note(*height))
            })
            .collect();
        let weight = 0.1 + 0.15 * real / lowest.len().max(1) as f32;
        Bass { lowest, weight }
    }
}

/// Cada cuánto se escucha, en milésimas de segundo.
const STEP: usize = 250;

struct Bass {
    /// La nota más grave de cada momento.
    lowest: Vec<Option<usize>>,
    /// Cuánto se le cree.
    weight: f32,
}

impl Bass {
    /// Cuánto descansa el bajo en una nota: todo el tiempo, al empezar y al terminar.
    fn rest(&self, root: usize) -> f32 {
        let share = |part: &[Option<usize>]| {
            let known = part.iter().flatten().count().max(1) as f32;
            part.iter().flatten().filter(|note| **note == root).count() as f32 / known
        };
        let edge = (4000 / STEP).min(self.lowest.len());
        0.4 * share(&self.lowest)
            + 0.15 * share(&self.lowest[..edge])
            + 0.45 * share(&self.lowest[self.lowest.len() - edge..])
    }
}

#[cfg(test)]
mod tests {
    use crate::key;
    use crate::testing::{Tape, RATE};

    /// Acordes de dos segundos, con su bajo. `tuned` es cuánto se aparta de 440, en semitonos.
    fn played(chords: &[(i32, bool)], tuned: f32) -> Vec<f32> {
        let mut tape = Tape::new(2.0 * chords.len() as f64);
        for (n, (root, minor)) in chords.iter().enumerate() {
            let third = if *minor { 3 } else { 4 };
            // Desde el do más grave de la guitarra.
            for (note, loud) in
                [(root - 12, 0.2), (*root, 0.1), (root + third, 0.1), (root + 7, 0.1)]
            {
                let hertz = 130.81 * 2.0_f32.powf((note as f32 + tuned) / 12.0);
                tape.add(2.0 * n as f64, 2.0, |time| {
                    let turn = std::f32::consts::TAU * hertz * time;
                    let fade = (time * 50.0).min((2.0 - time) * 50.0).min(1.0) * (-time).exp();
                    loud * fade * (turn.sin() + 0.4 * (2.0 * turn).sin() + 0.2 * (3.0 * turn).sin())
                });
            }
        }
        tape.0
    }

    const MAJOR: [(i32, bool); 8] = [
        (0, false),
        (7, false),
        (9, true),
        (5, false),
        (0, false),
        (5, false),
        (7, false),
        (0, false),
    ];
    /// Las mismas notas que el de arriba, pero descansa en otro lado.
    const MINOR: [(i32, bool); 8] = [
        (9, true),
        (5, false),
        (0, false),
        (7, false),
        (9, true),
        (2, true),
        (7, false),
        (9, true),
    ];

    #[test]
    fn knows_every_key() {
        let majors = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
        let minors = ["Am", "Bbm", "Bm", "Cm", "C#m", "Dm", "Ebm", "Em", "Fm", "F#m", "Gm", "G#m"];
        for up in 0..12 {
            for (song, names) in [(MAJOR, majors), (MINOR, minors)] {
                let moved = song.map(|(root, minor)| (root + up, minor));
                let found = key(&played(&moved, 0.0), RATE);
                assert_eq!(found.key, Some(names[up as usize]), "{found:?}");
            }
        }
    }

    #[test]
    fn the_band_may_be_out_of_tune() {
        for tuned in [-0.35, -0.2, 0.2, 0.35] {
            assert_eq!(key(&played(&MAJOR, tuned), RATE).key, Some("C"), "{tuned}");
        }
    }

    #[test]
    fn noise_has_no_key() {
        assert_eq!(key(&[], RATE).key, None);
        assert_eq!(key(&vec![0.0; 200_000], RATE).key, None);
    }
}
