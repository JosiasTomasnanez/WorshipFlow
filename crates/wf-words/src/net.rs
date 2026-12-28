//! El modelo: Whisper en su tamaño más chico, de uso libre. Una mitad escucha y la otra dice qué tan probable es
//! cada pedacito de palabra que sigue. Acá está solo la cuenta: lo que aprendió viene en el archivo.

use crate::matrix::{dot, log_share, share, whole, Strip, Weights};
use crate::pack::{Damaged, Pack};
use crate::sound::HEIGHTS;

/// Con cuántos números representa cada cosa, y en cuántos grupos los mira.
const WIDE: usize = 384;
const HEADS: usize = 6;
const HEAD: usize = WIDE / HEADS;
/// Cada cuadro se mira con el anterior y el siguiente.
const AROUND: usize = 3;

struct Norm {
    weights: Vec<f32>,
    shift: Vec<f32>,
}

impl Norm {
    fn read(pack: &mut Pack) -> Result<Self, Damaged> {
        Ok(Self { weights: pack.numbers(WIDE)?, shift: pack.numbers(WIDE)? })
    }

    fn of(&self, all: &[f32]) -> Vec<f32> {
        let mut out = all.to_vec();
        for row in out.chunks_exact_mut(WIDE) {
            let mean = row.iter().sum::<f32>() / WIDE as f32;
            let spread = row.iter().map(|one| (one - mean).powi(2)).sum::<f32>() / WIDE as f32;
            let size = 1.0 / (spread + 1e-5).sqrt();
            for ((cell, weight), shift) in row.iter_mut().zip(&self.weights).zip(&self.shift) {
                *cell = (*cell - mean) * size * weight + shift;
            }
        }
        out
    }
}

struct Linear {
    weights: Weights,
    shift: Option<Vec<f32>>,
}

impl Linear {
    fn read(pack: &mut Pack, rows: usize, columns: usize) -> Result<Self, Damaged> {
        let weights = pack.weights(rows, columns)?;
        Ok(Self { weights, shift: Some(pack.numbers(columns)?) })
    }

    fn plain(pack: &mut Pack, rows: usize, columns: usize) -> Result<Self, Damaged> {
        Ok(Self { weights: pack.weights(rows, columns)?, shift: None })
    }

    fn of(&self, input: &[f32], wide: usize) -> Vec<f32> {
        let mut out = self.weights.times(whole(input, wide));
        if let Some(shift) = &self.shift {
            for row in out.chunks_exact_mut(shift.len()) {
                row.iter_mut().zip(shift).for_each(|(cell, shift)| *cell += shift);
            }
        }
        out
    }
}

/// Las dos vueltas que da al final de cada capa.
struct Think {
    norm: Norm,
    up: Linear,
    down: Linear,
}

impl Think {
    fn read(pack: &mut Pack) -> Result<Self, Damaged> {
        Ok(Self {
            norm: Norm::read(pack)?,
            up: Linear::read(pack, WIDE, 4 * WIDE)?,
            down: Linear::read(pack, 4 * WIDE, WIDE)?,
        })
    }

    fn add_to(&self, all: &mut [f32]) {
        let mut wide = self.up.of(&self.norm.of(all), WIDE);
        wide.iter_mut().for_each(|cell| *cell = bend(*cell));
        add(all, &self.down.of(&wide, 4 * WIDE));
    }
}

fn add(all: &mut [f32], more: &[f32]) {
    all.iter_mut().zip(more).for_each(|(cell, more)| *cell += more);
}

/// La curva que usa el modelo (GELU). La función de error va aproximada: le erra en la séptima cifra.
fn bend(x: f32) -> f32 {
    let at = x.abs() * std::f32::consts::FRAC_1_SQRT_2;
    let t = 1.0 / (1.0 + 0.327_591_1 * at);
    let sum = t
        * (0.254_829_6
            + t * (-0.284_496_74 + t * (1.421_413_7 + t * (-1.453_152 + t * 1.061_405_4))));
    let half = 0.5 * sum * (-at * at).exp();
    if x > 0.0 {
        x * (1.0 - half)
    } else {
        x * half
    }
}

/// En qué se puede fijar: una lista de cosas, ya ordenada para compararla con lo que se pregunte.
struct Notes {
    heads: Vec<(Weights, Weights)>,
}

impl Notes {
    fn new(keys: &[f32], values: &[f32]) -> Self {
        let count = keys.len() / WIDE;
        let heads = (0..HEADS)
            .map(|head| {
                let at = |line: usize, n: usize| line * WIDE + head * HEAD + n;
                (
                    Weights::new(HEAD, count, |n, line| keys[at(line, n)]),
                    Weights::new(count, HEAD, |line, n| values[at(line, n)]),
                )
            })
            .collect();
        Self { heads }
    }

    fn answer(&self, asked: &[f32]) -> Vec<f32> {
        let mut out = vec![0.0; asked.len()];
        for (head, (keys, values)) in self.heads.iter().enumerate() {
            let from = head * HEAD;
            let mut alike = keys.times(Strip { data: asked, wide: WIDE, from });
            for row in alike.chunks_exact_mut(keys.columns()) {
                row.iter_mut().for_each(|cell| *cell /= (HEAD as f32).sqrt());
                share(row);
            }
            let found = values.times(whole(&alike, keys.columns()));
            for (row, found) in out.chunks_exact_mut(WIDE).zip(found.chunks_exact(HEAD)) {
                row[from..from + HEAD].copy_from_slice(found);
            }
        }
        out
    }
}

struct Ear {
    norm: Norm,
    ask: Linear,
    key: Linear,
    value: Linear,
    out: Linear,
    think: Think,
}

struct Mouth {
    norm: Norm,
    ask: Linear,
    key: Linear,
    value: Linear,
    out: Linear,
    heard: Norm,
    ask_heard: Linear,
    out_heard: Linear,
    think: Think,
}

pub struct Net {
    first: Linear,
    second: Linear,
    places: Vec<f32>,
    ears: Vec<Ear>,
    heard: Norm,
    notes: Vec<(Linear, Linear)>,
    pieces: Vec<f32>,
    turns: Vec<f32>,
    mouths: Vec<Mouth>,
    said: Norm,
    guess: Weights,
}

/// Lo que escuchó, listo para preguntarle.
pub struct Heard(Vec<Notes>);

/// Lo que se lleva dicho: muchas frases a la vez, que comparten el principio.
#[derive(Default)]
pub struct Said {
    /// De cada pedacito, cuál venía antes.
    before: Vec<Option<usize>>,
    /// De cada capa, con qué se compara y qué contesta cada pedacito.
    keys: Vec<Vec<f32>>,
    values: Vec<Vec<f32>>,
}

impl Said {
    /// Ese y los de antes.
    fn path(&self, last: usize) -> Vec<usize> {
        std::iter::successors(Some(last), |at| self.before[*at]).collect()
    }
}

impl Net {
    pub fn read(pack: &mut Pack) -> Result<Self, Damaged> {
        let layers = pack.list.layers;
        let (frames, longest, pieces) = (pack.list.frames, pack.list.longest, pack.list.pieces);
        let first = Linear::read(pack, AROUND * HEIGHTS, WIDE)?;
        let second = Linear::read(pack, AROUND * WIDE, WIDE)?;
        let places = pack.table(frames, WIDE)?;
        let ears = (0..layers)
            .map(|_| {
                Ok(Ear {
                    norm: Norm::read(pack)?,
                    ask: Linear::read(pack, WIDE, WIDE)?,
                    key: Linear::plain(pack, WIDE, WIDE)?,
                    value: Linear::read(pack, WIDE, WIDE)?,
                    out: Linear::read(pack, WIDE, WIDE)?,
                    think: Think::read(pack)?,
                })
            })
            .collect::<Result<_, Damaged>>()?;
        let heard = Norm::read(pack)?;
        let notes = (0..layers)
            .map(|_| Ok((Linear::plain(pack, WIDE, WIDE)?, Linear::read(pack, WIDE, WIDE)?)))
            .collect::<Result<_, Damaged>>()?;
        let table = pack.table(pieces, WIDE)?;
        let turns = pack.table(longest, WIDE)?;
        let mouths = (0..layers)
            .map(|_| {
                Ok(Mouth {
                    norm: Norm::read(pack)?,
                    ask: Linear::read(pack, WIDE, WIDE)?,
                    key: Linear::plain(pack, WIDE, WIDE)?,
                    value: Linear::read(pack, WIDE, WIDE)?,
                    out: Linear::read(pack, WIDE, WIDE)?,
                    heard: Norm::read(pack)?,
                    ask_heard: Linear::read(pack, WIDE, WIDE)?,
                    out_heard: Linear::read(pack, WIDE, WIDE)?,
                    think: Think::read(pack)?,
                })
            })
            .collect::<Result<_, Damaged>>()?;
        let said = Norm::read(pack)?;
        let guess = Weights::new(WIDE, pieces, |n, piece| table[piece * WIDE + n]);
        Ok(Self {
            first,
            second,
            places,
            ears,
            heard,
            notes,
            pieces: table,
            turns,
            mouths,
            said,
            guess,
        })
    }

    /// `sound` son los cuadros, con todas las alturas de cada uno.
    pub fn hear(&self, sound: &[f32]) -> Heard {
        let mut all = self.first.of(&together(sound, HEIGHTS, 1), AROUND * HEIGHTS);
        all.iter_mut().for_each(|cell| *cell = bend(*cell));
        let mut all = self.second.of(&together(&all, WIDE, 2), AROUND * WIDE);
        all.iter_mut().zip(&self.places).for_each(|(cell, place)| *cell = bend(*cell) + place);
        for ear in &self.ears {
            let input = ear.norm.of(&all);
            let notes = Notes::new(&ear.key.of(&input, WIDE), &ear.value.of(&input, WIDE));
            let found = notes.answer(&ear.ask.of(&input, WIDE));
            add(&mut all, &ear.out.of(&found, WIDE));
            ear.think.add_to(&mut all);
        }
        let all = self.heard.of(&all);
        let notes = |(key, value): &(Linear, Linear)| {
            Notes::new(&key.of(&all, WIDE), &value.of(&all, WIDE))
        };
        Heard(self.notes.iter().map(notes).collect())
    }

    /// Suma pedacitos a lo que se lleva dicho, cada uno con el que va antes. De cada uno, qué tan probable es cada
    /// cosa que le siga, en logaritmos. El primero queda en el lugar que devuelve, y los demás atrás.
    pub fn say(
        &self,
        heard: &Heard,
        said: &mut Said,
        pieces: &[(usize, Option<usize>)],
    ) -> (usize, Vec<f32>) {
        let first = said.before.len();
        said.before.extend(pieces.iter().map(|(_, before)| before));
        said.keys.resize_with(self.mouths.len(), Vec::new);
        said.values.resize_with(self.mouths.len(), Vec::new);
        let paths: Vec<Vec<usize>> = (first..said.before.len()).map(|at| said.path(at)).collect();
        let mut all = Vec::with_capacity(pieces.len() * WIDE);
        for ((piece, _), path) in pieces.iter().zip(&paths) {
            let (word, turn) = (piece * WIDE, (path.len() - 1) * WIDE);
            let both = self.pieces[word..word + WIDE].iter().zip(&self.turns[turn..turn + WIDE]);
            all.extend(both.map(|(word, turn)| word + turn));
        }
        for (layer, mouth) in self.mouths.iter().enumerate() {
            let input = mouth.norm.of(&all);
            let (keys, values) = (&mut said.keys[layer], &mut said.values[layer]);
            keys.extend(mouth.key.of(&input, WIDE));
            values.extend(mouth.value.of(&input, WIDE));
            let asked = mouth.ask.of(&input, WIDE);
            let mut found = vec![0.0; asked.len()];
            for ((asked, path), out) in
                asked.chunks_exact(WIDE).zip(&paths).zip(found.chunks_exact_mut(WIDE))
            {
                look_back(asked, path, (keys, values), out);
            }
            add(&mut all, &mouth.out.of(&found, WIDE));
            let asked = mouth.ask_heard.of(&mouth.heard.of(&all), WIDE);
            add(&mut all, &mouth.out_heard.of(&heard.0[layer].answer(&asked), WIDE));
            mouth.think.add_to(&mut all);
        }
        let mut next = self.guess.times(whole(&self.said.of(&all), WIDE));
        next.chunks_exact_mut(self.guess.columns()).for_each(log_share);
        (first, next)
    }
}

/// Se fija en lo que se dijo antes, en la misma frase.
fn look_back(asked: &[f32], path: &[usize], (keys, values): (&[f32], &[f32]), out: &mut [f32]) {
    for from in (0..WIDE).step_by(HEAD) {
        let part = |all: &[f32], at: usize| -> [f32; HEAD] {
            std::array::from_fn(|n| all[at * WIDE + from + n])
        };
        let mut alike: Vec<f32> = path
            .iter()
            .map(|&at| dot(&asked[from..from + HEAD], &part(keys, at)) / (HEAD as f32).sqrt())
            .collect();
        share(&mut alike);
        for (&at, weight) in path.iter().zip(&alike) {
            for (cell, value) in out[from..from + HEAD].iter_mut().zip(part(values, at)) {
                *cell += weight * value;
            }
        }
    }
}

/// Cada cuadro, o uno de cada `step`, con el de antes y el de después.
fn together(all: &[f32], wide: usize, step: usize) -> Vec<f32> {
    let count = all.len() / wide;
    let mut out = Vec::with_capacity(count.div_ceil(step) * AROUND * wide);
    for at in (0..count).step_by(step) {
        for near in at..at + AROUND {
            match near.checked_sub(1).filter(|near| *near < count) {
                Some(near) => out.extend_from_slice(&all[near * wide..(near + 1) * wide]),
                None => out.resize(out.len() + wide, 0.0),
            }
        }
    }
    out
}
