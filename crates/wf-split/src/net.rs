//! La red que reconoce un instrumento. Mira doce segundos de la canción como si fueran una foto: el tiempo para un
//! lado y lo grave o agudo para el otro. La achica seis veces, para entender el conjunto, y la vuelve a agrandar
//! acordándose de lo que vio en cada tamaño. De cada punto dice cuánto es de su instrumento.
//!
//! La forma es la de Spleeter, de Deezer, que publicó lo que aprendió con licencia libre. El código es nuestro.

use crate::map::{Map, Place, Sieve, Walk};
use crate::pack::{Damaged, Pack};

/// Los dos lados.
pub const SIDES: usize = 2;
/// Cada punto se mira con los que tiene hasta a dos de distancia.
const AROUND: usize = 5;
/// El último paso mira uno sí y uno no, y son cuatro.
const LAST: usize = 4;
/// Cuántas capas hay después de cada achicada.
const LAYERS: [usize; 6] = [16, 32, 64, 128, 256, 512];

/// Lo lleva al tamaño con que aprendió.
struct Norm {
    times: Vec<f32>,
    plus: Vec<f32>,
}

struct Down {
    sieve: Sieve,
    norm: Norm,
    layers: usize,
}

struct Up {
    /// Según si el punto que sale es par o impar, para abajo y para el costado, le quedan otros cerca.
    sieves: [[Sieve; 2]; 2],
    norm: Norm,
    layers: usize,
}

pub struct Net {
    downs: Vec<Down>,
    ups: Vec<Up>,
    last: Vec<f32>,
    plus: Vec<f32>,
}

impl Net {
    pub fn open(file: &[u8]) -> Result<Self, Damaged> {
        let mut pack = Pack::open(file)?;
        let net = Self::read(&mut pack, &LAYERS)?;
        pack.finish()?;
        Ok(net)
    }

    fn read(pack: &mut Pack, layers: &[usize]) -> Result<Self, Damaged> {
        let mut downs = Vec::new();
        let mut deep = SIDES;
        for &out in layers {
            let table = pack.table(AROUND * AROUND * deep * out)?;
            let plus = pack.numbers(out)?;
            let sieve = Sieve::new(AROUND, AROUND * deep, plus, |row, number, layer| {
                table[(row * AROUND * deep + number) * out + layer]
            });
            downs.push(Down { sieve, norm: Norm::read(pack, out)?, layers: out });
            deep = out;
        }
        let mut ups = Vec::new();
        for step in (0..layers.len()).rev() {
            // Al agrandar se le suma al lado lo que vio cuando tenía este tamaño. Al llegar arriba ya no hay.
            let seen = if step > 0 { layers[step - 1] } else { 0 };
            let out = seen.max(1);
            let table = pack.table(AROUND * AROUND * out * deep)?;
            let plus = pack.numbers(out)?;
            let sieves = [0, 1].map(|down| {
                [0, 1].map(|side| {
                    let (rows, columns) = (near(down), near(side));
                    let long = columns.len() * deep;
                    Sieve::new(rows.len(), long, plus.clone(), |row, number, layer| {
                        let cell = rows[row] * AROUND + columns[number / deep];
                        table[(cell * out + layer) * deep + number % deep]
                    })
                })
            });
            ups.push(Up { sieves, norm: Norm::read(pack, out)?, layers: out });
            deep = out + seen;
        }
        let last = pack.numbers(LAST * LAST * deep * SIDES)?;
        let plus = pack.numbers(SIDES)?;
        Ok(Self { downs, ups, last, plus })
    }

    /// Recibe qué tan fuerte es cada punto, y contesta cuánto es de este instrumento, de 0 a 1.
    pub fn look(&self, input: &Map) -> Map {
        let mut seen: Vec<Map> = Vec::new();
        let mut lit: Option<Map> = None;
        for (step, down) in self.downs.iter().enumerate() {
            let raw = down.pass(lit.as_ref().unwrap_or(input));
            // Lo más chico se usa como salió.
            lit = (step + 1 < self.downs.len()).then(|| down.light(&raw));
            seen.push(raw);
        }
        let smallest = seen.pop().expect("hay algún paso");
        let whole = self.ups.iter().fold(smallest, |now, up| up.pass(&now, seen.pop()));
        self.judge(&whole)
    }

    fn judge(&self, whole: &Map) -> Map {
        let mut out = Map::new(whole.tall, whole.wide, SIDES);
        for y in 0..whole.tall {
            for (x, cells) in out.row_mut(y).chunks_exact_mut(SIDES).enumerate() {
                cells.copy_from_slice(&self.plus);
                for (n, times) in self.last.chunks_exact(whole.deep * SIDES).enumerate() {
                    let near = |at: usize, n: usize| at as isize - 3 + 2 * n as isize;
                    let Some(point) = whole.point(near(y, n / LAST), near(x, n % LAST)) else {
                        continue;
                    };
                    for (number, times) in point.iter().zip(times.chunks_exact(SIDES)) {
                        cells
                            .iter_mut()
                            .zip(times)
                            .for_each(|(cell, times)| *cell += number * times);
                    }
                }
                cells.iter_mut().for_each(|cell| *cell = 1.0 / (1.0 + (-*cell).exp()));
            }
        }
        out
    }
}

impl Down {
    /// La mitad de alto y de ancho.
    fn pass(&self, input: &Map) -> Map {
        let mut out = Map::new(input.tall / 2, input.wide / 2, self.layers);
        let place = Place { first: 0, every: 1, layer: 0 };
        for y in 0..out.tall {
            let walk = Walk { y: 2 * y as isize - 1, x: -1, jump: 2, count: out.wide };
            self.sieve.pass(input, walk, out.row_mut(y), self.layers, place);
        }
        out
    }

    fn light(&self, raw: &Map) -> Map {
        let mut out = Map::new(raw.tall, raw.wide, raw.deep);
        let Norm { times, plus } = &self.norm;
        for y in 0..raw.tall {
            let points = raw.row(y).chunks_exact(self.layers);
            for (cells, point) in out.row_mut(y).chunks_exact_mut(self.layers).zip(points) {
                for (((cell, number), times), plus) in
                    cells.iter_mut().zip(point).zip(times).zip(plus)
                {
                    *cell = soften(number * times + plus);
                }
            }
        }
        out
    }
}

impl Up {
    /// El doble de alto y de ancho, con lo que vio antes en ese tamaño.
    fn pass(&self, input: &Map, seen: Option<Map>) -> Map {
        let before = seen.as_ref().map_or(0, |seen| seen.deep);
        let deep = before + self.layers;
        let mut out = Map::new(input.tall * 2, input.wide * 2, deep);
        for y in 0..out.tall {
            let row = out.row_mut(y);
            for (side, sieve) in self.sieves[y % 2].iter().enumerate() {
                let walk = Walk { y: (y / 2) as isize - 1, x: -1, jump: 1, count: input.wide };
                sieve.pass(input, walk, row, deep, Place { first: side, every: 2, layer: before });
            }
            for cells in row.chunks_exact_mut(deep) {
                let made = cells[before..].iter_mut().zip(&self.norm.times).zip(&self.norm.plus);
                made.for_each(|((cell, times), plus)| *cell = soften(*cell) * times + plus);
            }
            if let Some(seen) = &seen {
                for (cells, point) in
                    row.chunks_exact_mut(deep).zip(seen.row(y).chunks_exact(before))
                {
                    cells[..before].copy_from_slice(point);
                }
            }
        }
        out
    }
}

/// De los cinco lugares de la tabla, a cuáles mira un punto par (dos) o uno impar (tres).
fn near(odd: usize) -> &'static [usize] {
    if odd == 1 {
        &[4, 2, 0]
    } else {
        &[3, 1]
    }
}

impl Norm {
    fn read(pack: &mut Pack, layers: usize) -> Result<Self, Damaged> {
        let [times, plus, center, spread] = [
            pack.numbers(layers)?,
            pack.numbers(layers)?,
            pack.numbers(layers)?,
            pack.numbers(layers)?,
        ];
        let times: Vec<f32> = times
            .iter()
            .zip(&spread)
            .map(|(times, spread)| times / (spread + 1e-3).sqrt())
            .collect();
        let plus = plus.iter().zip(&center).zip(&times);
        let plus = plus.map(|((plus, center), times)| plus - center * times).collect();
        Ok(Self { times, plus })
    }
}

/// Lo positivo queda igual, y lo negativo no baja de menos uno: `e^x - 1`. Escrito sin preguntar, se hacen varios
/// juntos.
#[inline]
fn soften(x: f32) -> f32 {
    let turns = x.clamp(-20.0, 0.0) * std::f32::consts::LOG2_E;
    let whole = (turns - 0.5) as i32;
    let rest = (turns - whole as f32) * std::f32::consts::LN_2;
    let power =
        1.0 + rest * (1.0 + rest * (0.5 + rest * (1.0 / 6.0 + rest * (1.0 / 24.0 + rest / 120.0))));
    x.max(0.0) + (f32::from_bits(((whole + 127) << 23) as u32) * power - 1.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Números que parecen al azar y son siempre los mismos.
    struct Dice(u32);

    impl Dice {
        fn roll(&mut self) -> i32 {
            self.0 = self.0.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (self.0 >> 24) as i32 % 9 - 4
        }
    }

    /// Lo mismo que lee la red, para poder hacer las cuentas de la manera larga.
    struct Layer {
        table: Vec<f32>,
        plus: Vec<f32>,
        norm: [Vec<f32>; 4],
        layers: usize,
    }

    /// Una red chica al azar: el archivo, y lo que tiene adentro.
    fn small(layers: &[usize]) -> (Vec<u8>, [Vec<Layer>; 2], [Vec<f32>; 2]) {
        let mut dice = Dice(7);
        let mut file = [b"WFS1".as_slice(), &[0; 32]].concat();
        let floats = |file: &mut Vec<u8>, some: &[f32]| {
            some.iter().for_each(|one| file.extend(one.to_le_bytes()));
        };
        let mut layer = |file: &mut Vec<u8>, count: usize, out: usize| {
            let table: Vec<i32> = (0..count).map(|_| dice.roll()).collect();
            file.push(8);
            for block in table.chunks(16) {
                // Un paso vale un octavo.
                file.push(200);
                file.extend((0..16).map(|n| (block.get(n).unwrap_or(&0) + 128) as u8));
            }
            let mut some = |least: f32| -> Vec<f32> {
                (0..out).map(|_| (dice.roll() as f32 / 8.0).max(least)).collect()
            };
            let plus = some(-9.0);
            let norm = [some(-9.0), some(-9.0), some(-9.0), some(0.1)];
            floats(file, &plus);
            norm.iter().for_each(|one| floats(file, one));
            let table = table.iter().map(|cell| *cell as f32 / 8.0).collect();
            Layer { table, plus, norm, layers: out }
        };
        let (mut downs, mut ups, mut deep) = (Vec::new(), Vec::new(), SIDES);
        for &out in layers {
            downs.push(layer(&mut file, 25 * deep * out, out));
            deep = out;
        }
        for step in (0..layers.len()).rev() {
            let seen = if step > 0 { layers[step - 1] } else { 0 };
            ups.push(layer(&mut file, 25 * seen.max(1) * deep, seen.max(1)));
            deep = seen.max(1) + seen;
        }
        let last: Vec<f32> = (0..16 * deep * SIDES).map(|n| (n % 5) as f32 / 8.0 - 0.25).collect();
        let plus = vec![0.125, -0.25];
        floats(&mut file, &last);
        floats(&mut file, &plus);
        (file, [downs, ups], [last, plus])
    }

    /// Cada punto con todos los que lo tocan, uno por uno. `mix` dice cuánto suma el punto `from` al `to`.
    fn slow(input: &Map, tall: usize, wide: usize, layer: &Layer, up: bool) -> Map {
        let mut out = Map::new(tall, wide, layer.layers);
        for y in 0..tall {
            for x in 0..wide {
                for o in 0..layer.layers {
                    let mut sum = layer.plus[o];
                    for (iy, ix) in
                        (0..input.tall).flat_map(|y| (0..input.wide).map(move |x| (y, x)))
                    {
                        // Al achicar, el punto chico mira desde uno antes. Al agrandar es al revés.
                        let near = |big: usize, small: usize| (big + 1).checked_sub(2 * small);
                        let cell = if up {
                            near(y, iy).zip(near(x, ix))
                        } else {
                            near(iy, y).zip(near(ix, x))
                        };
                        let Some((ky, kx)) = cell.filter(|(ky, kx)| *ky < 5 && *kx < 5) else {
                            continue;
                        };
                        let point = input.point(iy as isize, ix as isize).unwrap();
                        for (i, number) in point.iter().enumerate() {
                            let at = (ky * 5 + kx) * layer.layers * input.deep;
                            let at =
                                at + if up { o * input.deep + i } else { i * layer.layers + o };
                            sum += number * layer.table[at];
                        }
                    }
                    out.row_mut(y)[x * layer.layers + o] = sum;
                }
            }
        }
        out
    }

    fn each(map: &Map, change: impl Fn(usize, f32) -> f32) -> Map {
        let mut out = Map::new(map.tall, map.wide, map.deep);
        for y in 0..map.tall {
            for (n, cell) in out.row_mut(y).iter_mut().enumerate() {
                *cell = change(n % map.deep, map.row(y)[n]);
            }
        }
        out
    }

    fn beside(left: &Map, right: &Map) -> Map {
        let mut out = Map::new(left.tall, left.wide, left.deep + right.deep);
        for y in 0..left.tall {
            for x in 0..left.wide {
                let cells = &mut out.row_mut(y)[x * (left.deep + right.deep)..];
                cells[..left.deep].copy_from_slice(left.point(y as isize, x as isize).unwrap());
                cells[left.deep..left.deep + right.deep]
                    .copy_from_slice(right.point(y as isize, x as isize).unwrap());
            }
        }
        out
    }

    #[test]
    fn looks_the_same_as_doing_it_the_long_way() {
        let (file, [downs, ups], [last, plus]) = small(&[3, 5, 9]);
        let mut pack = Pack::open(&file).unwrap();
        let net = Net::read(&mut pack, &[3, 5, 9]).unwrap();
        pack.finish().unwrap();

        let mut dice = Dice(99);
        let mut input = Map::new(16, 24, SIDES);
        for y in 0..input.tall {
            input.row_mut(y).iter_mut().for_each(|cell| *cell = dice.roll().abs() as f32 / 16.0);
        }

        let elu = |x: f32| if x < 0.0 { x.exp() - 1.0 } else { x };
        let norm = |[times, plus, center, spread]: &[Vec<f32>; 4], n: usize, x: f32| {
            (x - center[n]) / (spread[n] + 1e-3).sqrt() * times[n] + plus[n]
        };
        let mut seen = Vec::new();
        let mut now = each(&input, |_, x| x);
        for down in &downs {
            seen.push(slow(&now, now.tall / 2, now.wide / 2, down, false));
            now = each(seen.last().unwrap(), |n, x| elu(norm(&down.norm, n, x)));
        }
        now = seen.pop().unwrap();
        for up in &ups {
            let raw = slow(&now, now.tall * 2, now.wide * 2, up, true);
            now = each(&raw, |n, x| norm(&up.norm, n, elu(x)));
            if let Some(seen) = seen.pop() {
                now = beside(&seen, &now);
            }
        }

        let got = net.look(&input);
        for (y, x) in (0..16).flat_map(|y| (0..24).map(move |x| (y, x))) {
            for side in 0..SIDES {
                let mut sum = plus[side];
                for (ky, kx) in (0..4).flat_map(|ky| (0..4).map(move |kx| (ky, kx))) {
                    let point = now.point(y - 3 + 2 * ky, x - 3 + 2 * kx);
                    sum += point
                        .map_or(0.0, |point| point[0] * last[((ky * 4 + kx) * 2) as usize + side]);
                }
                let wanted = 1.0 / (1.0 + (-sum).exp());
                let found = got.point(y, x).unwrap()[side];
                assert!((wanted - found).abs() < 1e-3, "{y} {x} {side}: {wanted} y dio {found}");
            }
        }
    }

    #[test]
    fn softens_like_the_exact_function() {
        for n in -400..100 {
            let x = n as f32 / 20.0;
            let exact = if x < 0.0 { x.exp() - 1.0 } else { x };
            assert!((soften(x) - exact).abs() < 3e-6, "{x}: {} y era {exact}", soften(x));
        }
    }

    #[test]
    fn refuses_a_file_with_something_missing_or_left_over() {
        let (file, ..) = small(&LAYERS[..2]);
        assert!(Net::open(&file).is_err());
        assert!(Net::open(&file[..200]).is_err());
    }
}
