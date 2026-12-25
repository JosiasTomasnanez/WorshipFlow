//! Multiplicar tablas de números. Es casi todo el trabajo de entender una palabra, así que va de a ocho columnas:
//! escrito así, el compilador usa las instrucciones que hacen varias cuentas juntas, también en el navegador.

/// Columnas que se hacen juntas.
const WIDE: usize = 8;
/// Filas que se hacen juntas.
const TALL: usize = 4;

type Lane = [f32; WIDE];

/// Por qué se multiplica. Está guardada en el orden en que se recorre.
pub struct Weights {
    rows: usize,
    columns: usize,
    lanes: Vec<Lane>,
}

/// Una franja de una tabla más ancha: de cada fila, desde qué columna.
#[derive(Clone, Copy)]
pub struct Strip<'a> {
    pub data: &'a [f32],
    pub wide: usize,
    pub from: usize,
}

impl Weights {
    pub fn new(rows: usize, columns: usize, at: impl Fn(usize, usize) -> f32) -> Self {
        let mut lanes = Vec::with_capacity(rows * columns.div_ceil(WIDE));
        for from in (0..columns).step_by(WIDE) {
            for row in 0..rows {
                lanes.push(std::array::from_fn(|n| {
                    if from + n < columns {
                        at(row, from + n)
                    } else {
                        0.0
                    }
                }));
            }
        }
        Self { rows, columns, lanes }
    }

    pub fn columns(&self) -> usize {
        self.columns
    }

    /// Una fila de resultados por cada fila de `input`.
    pub fn times(&self, input: Strip) -> Vec<f32> {
        let count = input.data.len() / input.wide;
        let mut out = vec![0.0; count * self.columns];
        for (panel, lanes) in self.lanes.chunks_exact(self.rows).enumerate() {
            let from = panel * WIDE;
            let some = WIDE.min(self.columns - from);
            for first in (0..count).step_by(TALL) {
                let row = |n: usize| {
                    // Al final puede faltar alguna: se repite la última, y lo que da no se usa.
                    let at = (first + n).min(count - 1) * input.wide + input.from;
                    &input.data[at..at + self.rows]
                };
                let sums = add_up(lanes, [row(0), row(1), row(2), row(3)]);
                for (n, sum) in sums.iter().enumerate().take(count - first) {
                    let at = (first + n) * self.columns + from;
                    out[at..at + some].copy_from_slice(&sum[..some]);
                }
            }
        }
        out
    }
}

#[inline]
fn add_up(lanes: &[Lane], rows: [&[f32]; TALL]) -> [Lane; TALL] {
    let mut sums = [[0.0; WIDE]; TALL];
    let [a, b, c, d] = rows;
    for ((((lane, a), b), c), d) in lanes.iter().zip(a).zip(b).zip(c).zip(d) {
        for (sum, times) in sums.iter_mut().zip([a, b, c, d]) {
            for (cell, weight) in sum.iter_mut().zip(lane) {
                *cell += times * weight;
            }
        }
    }
    sums
}

/// Todas las filas de una tabla de ese ancho.
pub fn whole(data: &[f32], wide: usize) -> Strip<'_> {
    Strip { data, wide, from: 0 }
}

pub fn dot(one: &[f32], other: &[f32]) -> f32 {
    let mut sums = [0.0; WIDE];
    for (one, other) in one.chunks_exact(WIDE).zip(other.chunks_exact(WIDE)) {
        for ((sum, one), other) in sums.iter_mut().zip(one).zip(other) {
            *sum += one * other;
        }
    }
    sums.iter().sum()
}

/// Los convierte en partes de uno.
pub fn share(row: &mut [f32]) {
    let top = row.iter().copied().fold(f32::MIN, f32::max);
    let mut sum = 0.0;
    for cell in row.iter_mut() {
        *cell = (*cell - top).exp();
        sum += *cell;
    }
    for cell in row.iter_mut() {
        *cell /= sum;
    }
}

/// Lo mismo, en logaritmos.
pub fn log_share(row: &mut [f32]) {
    let total = log_sum(row.iter().copied());
    for cell in row.iter_mut() {
        *cell -= total;
    }
}

/// El logaritmo de la suma de lo que está en logaritmos.
pub fn log_sum(all: impl Iterator<Item = f32> + Clone) -> f32 {
    let top = all.clone().fold(f32::NEG_INFINITY, f32::max);
    if top.is_infinite() {
        return top;
    }
    top + all.map(|one| (one - top).exp()).sum::<f32>().ln()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn multiplies_any_size() {
        for (count, rows, columns) in [(1, 3, 5), (4, 8, 8), (7, 16, 9), (9, 5, 24)] {
            let input: Vec<f32> = (0..count * (rows + 2)).map(|n| (n % 7) as f32 - 3.0).collect();
            let weight = |row: usize, column: usize| ((row * 5 + column * 3) % 11) as f32 - 5.0;
            let out = Weights::new(rows, columns, weight).times(Strip {
                data: &input,
                wide: rows + 2,
                from: 1,
            });
            for (n, got) in out.iter().enumerate() {
                let (line, column) = (n / columns, n % columns);
                let wanted: f32 = (0..rows)
                    .map(|row| input[line * (rows + 2) + 1 + row] * weight(row, column))
                    .sum();
                assert_eq!(*got, wanted, "{count}×{rows}×{columns}, {line} {column}");
            }
        }
    }

    #[test]
    fn shares_add_up_to_one() {
        let mut row = vec![1000.0, 1001.0, 999.0];
        let mut logs = row.clone();
        share(&mut row);
        log_share(&mut logs);
        assert!((row.iter().sum::<f32>() - 1.0).abs() < 1e-6);
        assert!(row.iter().zip(&logs).all(|(one, log)| (one.ln() - log).abs() < 1e-4));
        assert_eq!(log_sum([f32::NEG_INFINITY].into_iter()), f32::NEG_INFINITY);
    }
}
