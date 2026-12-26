//! Donde se va casi todo el tiempo: cada número que sale es la suma de todos los que entran, cada uno por lo suyo.

use wide::f32x4;

use crate::pack::{Damaged, Pack};

/// Números que salen y que se hacen juntos.
const LANES: usize = 8;
/// Filas que se hacen juntas. Así cada número de la tabla se trae de la memoria una sola vez para todas.
const ROWS: usize = 4;

type Lane = [f32x4; LANES / 4];

/// Por qué se multiplica cada uno de los que entran para cada uno de los que salen.
pub struct Table {
    /// Cuántos entran y cuántos salen, por fila.
    pub wide: usize,
    pub out: usize,
    lanes: Vec<Lane>,
}

impl Table {
    /// `at` dice por qué se multiplica, según cuál sale y cuál entra.
    pub fn new([out, wide]: [usize; 2], at: impl Fn(usize, usize) -> f32) -> Self {
        let mut lanes = Vec::with_capacity(out.div_ceil(LANES) * wide);
        for from in (0..out).step_by(LANES) {
            for number in 0..wide {
                let one = |n: usize| if n < out { at(n, number) } else { 0.0 };
                lanes.push(std::array::from_fn(|four| {
                    f32x4::from(std::array::from_fn::<_, 4, _>(|n| one(from + four * 4 + n)))
                }));
            }
        }
        Self { wide, out, lanes }
    }

    /// Como viene en el archivo: primero todo lo que hace falta para el primero que sale.
    pub fn read(pack: &mut Pack, [out, wide]: [usize; 2]) -> Result<Self, Damaged> {
        let cells = pack.table(out * wide)?;
        Ok(Self::new([out, wide], |to, from| cells[to * wide + from]))
    }

    /// Le suma a cada fila de `sums` lo que da la suya de `rows`.
    pub fn add(&self, rows: &[f32], sums: &mut [f32]) {
        // Las que se hacen juntas se intercalan: es como se las va a leer. Si faltan, van vacías.
        let mut mixed = vec![[0.0; ROWS]; rows.len().div_ceil(self.wide * ROWS) * self.wide];
        let several = rows.chunks(self.wide * ROWS).zip(mixed.chunks_exact_mut(self.wide));
        for (rows, mixed) in several {
            for (n, row) in rows.chunks_exact(self.wide).enumerate() {
                mixed.iter_mut().zip(row).for_each(|(mixed, one)| mixed[n] = *one);
            }
        }
        for (at, panel) in self.lanes.chunks_exact(self.wide).enumerate() {
            let from = at * LANES;
            let to = (from + LANES).min(self.out);
            let several = mixed.chunks_exact(self.wide).zip(sums.chunks_mut(self.out * ROWS));
            for (mixed, sums) in several {
                let made = multiply(panel, mixed);
                for (made, sums) in made.iter().zip(sums.chunks_exact_mut(self.out)) {
                    let made = made.iter().flat_map(|four| four.to_array());
                    sums[from..to].iter_mut().zip(made).for_each(|(sum, made)| *sum += made);
                }
            }
        }
    }
}

/// Acá adentro se va casi todo el tiempo de separar una canción. No hay nada que pueda fallar, ni que se guarde antes
/// de terminar: si no, el compilador lo hace varias veces más lento.
#[inline(always)]
fn multiply(panel: &[Lane], mixed: &[[f32; ROWS]]) -> [Lane; ROWS] {
    let mut made = [[f32x4::ZERO; LANES / 4]; ROWS];
    for (times, ones) in panel.iter().zip(mixed) {
        for (made, one) in made.iter_mut().zip(ones) {
            let one = f32x4::splat(*one);
            made[0] += times[0] * one;
            made[1] += times[1] * one;
        }
    }
    made
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_number_is_the_sum_of_what_comes_in_times_its_own() {
        let at = |to: usize, from: usize| ((to * 7 + from * 3) % 11) as f32 - 5.0;
        for (out, wide, rows) in [(8, 5, 4), (12, 3, 7), (3, 16, 1), (17, 9, 6), (1, 1, 2)] {
            let table = Table::new([out, wide], at);
            let given: Vec<f32> = (0..rows * wide).map(|n| (n % 13) as f32 - 6.0).collect();
            let mut sums = vec![0.5; rows * out];
            table.add(&given, &mut sums);
            for (row, sums) in sums.chunks_exact(out).enumerate() {
                for (to, sum) in sums.iter().enumerate() {
                    let wanted: f32 =
                        (0..wide).map(|from| at(to, from) * given[row * wide + from]).sum();
                    assert_eq!(*sum, wanted + 0.5, "{out} {wide} {rows}: {row} {to}");
                }
            }
        }
    }
}
