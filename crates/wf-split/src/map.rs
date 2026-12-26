//! Una lámina de números, y cómo se mira cada punto con los que tiene alrededor. Es casi todo el trabajo, así que
//! va de a ocho capas y de a cuatro puntos, con las instrucciones que hacen varias cuentas juntas. Van pedidas a
//! propósito: para el navegador, el compilador no se da cuenta solo, y tarda casi cuatro veces más.

use wide::f32x4;

/// Capas que se hacen juntas.
const WIDE: usize = 8;
/// Puntos que se hacen juntos.
const TALL: usize = 4;
/// Cuántos ceros hay alrededor, para mirar más allá del borde sin preguntar.
const EDGE: usize = 2;

type Lane = [f32x4; WIDE / 4];

/// `tall` renglones de `wide` puntos, y de cada punto `deep` números.
pub struct Map {
    pub tall: usize,
    pub wide: usize,
    pub deep: usize,
    data: Vec<f32>,
}

impl Map {
    pub fn new(tall: usize, wide: usize, deep: usize) -> Self {
        let size = (tall + 2 * EDGE) * (wide + 2 * EDGE) * deep;
        Self { tall, wide, deep, data: vec![0.0; size] }
    }

    fn stride(&self) -> usize {
        (self.wide + 2 * EDGE) * self.deep
    }

    /// Dónde está un punto. Puede caer en el borde.
    fn at(&self, y: isize, x: isize) -> usize {
        let from_edge = |n: isize| (n + EDGE as isize) as usize;
        from_edge(y) * self.stride() + from_edge(x) * self.deep
    }

    pub fn row(&self, y: usize) -> &[f32] {
        let from = self.at(y as isize, 0);
        &self.data[from..from + self.wide * self.deep]
    }

    pub fn row_mut(&mut self, y: usize) -> &mut [f32] {
        let from = self.at(y as isize, 0);
        let size = self.wide * self.deep;
        &mut self.data[from..from + size]
    }

    /// Los números de un punto que puede no existir.
    pub fn point(&self, y: isize, x: isize) -> Option<&[f32]> {
        let inside = (0..self.tall as isize).contains(&y) && (0..self.wide as isize).contains(&x);
        inside.then(|| &self.data[self.at(y, x)..][..self.deep])
    }
}

/// Por qué se multiplica lo que hay alrededor de un punto: `rows` renglones de `long` números seguidos. Está
/// guardado en el orden en que se recorre.
pub struct Sieve {
    rows: usize,
    long: usize,
    lanes: Vec<Lane>,
    plus: Vec<f32>,
}

/// Qué puntos de un renglón se hacen, y desde dónde mira cada uno.
#[derive(Clone, Copy)]
pub struct Walk {
    /// Qué esquina mira el primero.
    pub y: isize,
    pub x: isize,
    /// Cuánto se corre el siguiente.
    pub jump: usize,
    pub count: usize,
}

/// Dónde se guarda lo de cada punto: el primero, cada cuántos, y desde qué capa.
#[derive(Clone, Copy)]
pub struct Place {
    pub first: usize,
    pub every: usize,
    pub layer: usize,
}

impl Sieve {
    /// `plus` es lo que se suma siempre, y tiene uno por cada capa que sale. `at` dice por qué se multiplica cada
    /// número: de qué renglón, cuál es, y para qué capa.
    pub fn new(
        rows: usize,
        long: usize,
        plus: Vec<f32>,
        at: impl Fn(usize, usize, usize) -> f32,
    ) -> Self {
        let out = plus.len();
        let mut lanes = Vec::with_capacity(rows * long * out.div_ceil(WIDE));
        for from in (0..out).step_by(WIDE) {
            for row in 0..rows {
                for number in 0..long {
                    let one = |n: usize| {
                        let layer = from + n;
                        if layer < out {
                            at(row, number, layer)
                        } else {
                            0.0
                        }
                    };
                    lanes.push([0, 4].map(|half| {
                        f32x4::from(std::array::from_fn::<_, 4, _>(|n| one(half + n)))
                    }));
                }
            }
        }
        Self { rows, long, lanes, plus }
    }

    /// Hace un renglón de lo que sale, que tiene `deep` capas.
    pub fn pass(&self, input: &Map, walk: Walk, out: &mut [f32], deep: usize, place: Place) {
        let start = input.at(walk.y, walk.x);
        let stride = input.stride();
        let size = self.rows * self.long;
        for (panel, lanes) in self.lanes.chunks_exact(size).enumerate() {
            let from = panel * WIDE;
            let plus = &self.plus[from..self.plus.len().min(from + WIDE)];
            for first in (0..walk.count).step_by(TALL) {
                // Al final puede faltar alguno: se repite el último, y lo que da no se usa.
                let starts = std::array::from_fn(|n| {
                    start + (first + n).min(walk.count - 1) * walk.jump * input.deep
                });
                let sums = gather(lanes, self.long, &input.data, stride, starts);
                for (n, sum) in sums.iter().enumerate().take(walk.count - first) {
                    let at = (place.first + (first + n) * place.every) * deep + place.layer + from;
                    let sum = sum.iter().flat_map(|half| half.to_array());
                    for ((cell, sum), plus) in out[at..].iter_mut().zip(sum).zip(plus) {
                        *cell = sum + plus;
                    }
                }
            }
        }
    }
}

#[inline]
fn gather(
    lanes: &[Lane],
    long: usize,
    data: &[f32],
    stride: usize,
    starts: [usize; TALL],
) -> [Lane; TALL] {
    let mut sums = [[f32x4::ZERO; WIDE / 4]; TALL];
    for (row, lanes) in lanes.chunks_exact(long).enumerate() {
        let [a, b, c, d] = starts.map(|start| &data[start + row * stride..][..long]);
        for ((((lane, a), b), c), d) in lanes.iter().zip(a).zip(b).zip(c).zip(d) {
            for (sum, times) in sums.iter_mut().zip([a, b, c, d]) {
                let times = f32x4::splat(*times);
                sum[0] += times * lane[0];
                sum[1] += times * lane[1];
            }
        }
    }
    sums
}
