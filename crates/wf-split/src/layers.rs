//! De qué está hecha la red. Cada pieza lee lo suyo del archivo, en el orden en que está.

use wide::f32x4;

use crate::pack::{Damaged, Pack};
use crate::table::Table;

/// Un sonido desarmado: para cada altura y cada momento, `deep` números.
pub struct Sound {
    pub high: usize,
    pub long: usize,
    pub deep: usize,
    pub data: Vec<f32>,
}

impl Sound {
    pub fn new(high: usize, long: usize, deep: usize) -> Self {
        Self { high, long, deep, data: vec![0.0; high * long * deep] }
    }

    /// Lo que mide una altura, con todos sus momentos.
    pub fn wide(&self) -> usize {
        self.long * self.deep
    }

    pub fn row(&self, high: usize) -> &[f32] {
        &self.data[high * self.wide()..][..self.wide()]
    }

    pub fn row_mut(&mut self, high: usize) -> &mut [f32] {
        let wide = self.wide();
        &mut self.data[high * wide..][..wide]
    }

    /// Lo mismo, con los momentos en el lugar de las alturas y las alturas en el de los momentos.
    pub fn turned(&self) -> Self {
        let mut out = Self::new(self.long, self.high, self.deep);
        for high in 0..self.high {
            for (at, cells) in self.row(high).chunks_exact(self.deep).enumerate() {
                out.data[(at * self.high + high) * self.deep..][..self.deep].copy_from_slice(cells);
            }
        }
        out
    }
}

/// Lleva todo junto al tamaño con que aprendió.
pub struct Level {
    times: Vec<f32>,
    plus: Vec<f32>,
}

impl Level {
    pub fn read(pack: &mut Pack, deep: usize) -> Result<Self, Damaged> {
        Ok(Self { times: pack.numbers(deep)?, plus: pack.numbers(deep)? })
    }

    pub fn pass(&self, data: &mut [f32]) {
        let (center, spread) = spread(data);
        let scale = (1.0 / (spread + 1e-5).sqrt()) as f32;
        let center = center as f32;
        for cells in data.chunks_exact_mut(self.times.len()) {
            for ((cell, times), plus) in cells.iter_mut().zip(&self.times).zip(&self.plus) {
                *cell = (*cell - center) * scale * times + plus;
            }
        }
    }
}

/// El promedio, y el promedio de cuánto se aparta cada uno, al cuadrado.
pub fn spread(data: &[f32]) -> (f64, f64) {
    let count = data.len() as f64;
    let center = total(data, |cell| cell) / count;
    let from = center as f32;
    (center, total(data, |cell| (cell - from) * (cell - from)) / count)
}

fn total(data: &[f32], each: impl Fn(f32) -> f32) -> f64 {
    // De a tramos: en una sola suma de millones de números, los últimos ya no se notarían.
    let some = |some: &[f32]| {
        let mut lanes = [0.0_f32; 8];
        let eights = some.chunks_exact(8);
        let rest: f32 = eights.remainder().iter().map(|cell| each(*cell)).sum();
        for eight in eights {
            lanes.iter_mut().zip(eight).for_each(|(sum, cell)| *sum += each(*cell));
        }
        f64::from(lanes.iter().sum::<f32>() + rest)
    };
    data.chunks(512).map(some).sum()
}

/// Suma lo mismo a cada fila.
pub fn shift(data: &mut [f32], plus: &[f32]) {
    for cells in data.chunks_exact_mut(plus.len()) {
        cells.iter_mut().zip(plus).for_each(|(cell, plus)| *cell += plus);
    }
}

/// La segunda mitad de los números de cada fila dice cuánto pasa de la primera.
fn gate(data: &[f32], deep: usize, out: &mut [f32]) {
    for (out, cells) in out.chunks_exact_mut(deep / 2).zip(data.chunks_exact(deep)) {
        let (some, door) = cells.split_at(deep / 2);
        for ((out, some), door) in
            out.chunks_exact_mut(4).zip(some.chunks_exact(4)).zip(door.chunks_exact(4))
        {
            put(out, four(some) * open(four(door)));
        }
    }
}

#[inline(always)]
fn four(cells: &[f32]) -> f32x4 {
    f32x4::from([cells[0], cells[1], cells[2], cells[3]])
}

#[inline(always)]
fn put(to: &mut [f32], four: f32x4) {
    to.copy_from_slice(&four.to_array());
}

/// De 0 a 1.
#[inline(always)]
fn open(x: f32x4) -> f32x4 {
    f32x4::ONE / (f32x4::ONE + (-x).exp())
}

/// De -1 a 1.
#[inline(always)]
fn turn(x: f32x4) -> f32x4 {
    open(x + x) * 2.0 - 1.0
}

/// Lo positivo pasa casi entero, y lo negativo casi nada: `x` por la chance de que algo al azar sea menor.
#[inline(always)]
fn bend(x: f32x4) -> f32x4 {
    let far = x.abs() * std::f32::consts::FRAC_1_SQRT_2;
    let part = f32x4::ONE / (far * 0.327_591_1 + 1.0);
    let sum = [-1.453_152, 1.421_413_7, -0.284_496_74, 0.254_829_6]
        .into_iter()
        .fold(f32x4::splat(1.061_405_4), |sum, next| sum * part + next);
    let less = sum * part * (-far * far).exp() * 0.5;
    x * x.simd_lt(f32x4::ZERO).select(less, f32x4::ONE - less)
}

fn each(data: &mut [f32], change: impl Fn(f32x4) -> f32x4) {
    let mut fours = data.chunks_exact_mut(4);
    for cells in &mut fours {
        let changed = change(four(cells));
        put(cells, changed);
    }
    debug_assert!(fours.into_remainder().is_empty());
}

/// Mira cada momento de una altura con el de antes y el de después, y le suma algo a lo que había.
pub struct Touch {
    first: Level,
    near: Table,
    near_plus: Vec<f32>,
    /// De a uno: cada número con los suyos.
    own: Vec<f32>,
    own_plus: Vec<f32>,
    then: Level,
    last: Table,
    last_plus: Vec<f32>,
}

impl Touch {
    pub fn read(pack: &mut Pack, deep: usize) -> Result<Self, Damaged> {
        let few = deep / 4;
        let first = Level::read(pack, deep)?;
        let cells = pack.table(few * 2 * deep * 3)?;
        let near = Table::new([few * 2, deep * 3], |to, from| {
            cells[(to * deep + from % deep) * 3 + from / deep]
        });
        Ok(Self {
            first,
            near,
            near_plus: pack.numbers(few * 2)?,
            own: pack.numbers(few * 3)?,
            own_plus: pack.numbers(few)?,
            then: Level::read(pack, few)?,
            last: Table::read(pack, [deep, few])?,
            last_plus: pack.numbers(deep)?,
        })
    }

    /// `row` es una altura, con todos sus momentos.
    pub fn pass(&self, row: &mut [f32]) {
        let (deep, few) = (self.last.out, self.last.wide);
        let long = row.len() / deep;
        // Antes y después no hay nada.
        let mut level = vec![0.0; row.len() + deep * 2];
        level[deep..][..row.len()].copy_from_slice(row);
        self.first.pass(&mut level[deep..][..row.len()]);
        let seen: Vec<f32> =
            (0..long).flat_map(|at| &level[at * deep..][..deep * 3]).copied().collect();
        let mut made = vec![0.0; long * few * 2];
        self.near.add(&seen, &mut made);
        shift(&mut made, &self.near_plus);
        let mut some = vec![0.0; (long + 2) * few];
        gate(&made, few * 2, &mut some[few..][..long * few]);
        let mut own = vec![0.0; long * few];
        for (at, out) in own.chunks_exact_mut(few).enumerate() {
            let seen = &some[at * few..][..few * 3];
            for (n, (out, own)) in out.iter_mut().zip(self.own.chunks_exact(3)).enumerate() {
                *out = seen[n] * own[0]
                    + seen[few + n] * own[1]
                    + seen[few * 2 + n] * own[2]
                    + self.own_plus[n];
            }
        }
        self.then.pass(&mut own);
        each(&mut own, |x| x * open(x));
        self.last.add(&own, row);
        shift(row, &self.last_plus);
    }
}

/// Mira cada punto con todos los que tiene al lado, en altura y en el tiempo.
pub struct Around {
    table: Table,
    plus: Vec<f32>,
}

impl Around {
    pub fn read(pack: &mut Pack, [out, deep]: [usize; 2]) -> Result<Self, Damaged> {
        let cells = pack.table(out * deep * 9)?;
        let table = Table::new([out, deep * 9], |to, from| {
            cells[(to * deep + from % deep) * 9 + from / deep]
        });
        Ok(Self { table, plus: pack.numbers(out)? })
    }

    /// Hace cada altura, y se la pasa a `keep`.
    fn rows(&self, input: &Sound, mut keep: impl FnMut(usize, &[f32])) {
        let deep = input.deep;
        let mut seen = vec![0.0; input.long * deep * 9];
        let mut made = vec![0.0; input.long * self.table.out];
        for high in 0..input.high {
            for (n, near) in (high as isize - 1..=high as isize + 1).enumerate() {
                let row = usize::try_from(near).ok().filter(|near| *near < input.high);
                let row = row.map(|near| input.row(near));
                for (at, seen) in seen.chunks_exact_mut(deep * 9).enumerate() {
                    let seen = &mut seen[n * deep * 3..][..deep * 3];
                    seen.fill(0.0);
                    let Some(row) = row else { continue };
                    // En los bordes, al costado no hay nada.
                    let skip = usize::from(at == 0);
                    let count = 3 - skip - usize::from(at + 1 == input.long);
                    seen[skip * deep..][..count * deep]
                        .copy_from_slice(&row[(at + skip - 1) * deep..][..count * deep]);
                }
            }
            made.fill(0.0);
            self.table.add(&seen, &mut made);
            shift(&mut made, &self.plus);
            keep(high, &made);
        }
    }

    pub fn pass(&self, input: &Sound) -> Sound {
        let mut out = Sound::new(input.high, input.long, self.table.out);
        self.rows(input, |high, made| out.row_mut(high).copy_from_slice(made));
        out
    }

    /// Con la mitad de lo que sale decidiendo cuánto pasa de la otra.
    pub fn gated(&self, input: &Sound) -> Sound {
        let mut out = Sound::new(input.high, input.long, self.table.out / 2);
        self.rows(input, |high, made| gate(made, self.table.out, out.row_mut(high)));
        out
    }
}

/// Las alturas van en tres grupos: los graves enteros, y los otros dos cada vez más juntos. De cada uno, cuánto se
/// mira de una vez y cada cuánto.
pub const GROUPS: [(usize, usize); 3] = [(3, 1), (4, 4), (16, 16)];

/// Dónde empieza cada grupo, y dónde termina el último.
pub fn borders(high: usize) -> [usize; 4] {
    let at = |part: f64| (high as f64 * part).ceil() as usize;
    [0, at(0.175), at(0.175 + 0.392), high]
}

/// En cuántas queda cada grupo.
pub fn shorter(high: usize) -> [usize; 3] {
    let borders = borders(high);
    std::array::from_fn(|n| (borders[n + 1] - borders[n]).div_ceil(GROUPS[n].1))
}

/// Junta las alturas de un grupo.
pub struct Join {
    table: Table,
    plus: Vec<f32>,
    group: usize,
}

impl Join {
    pub fn read(pack: &mut Pack, group: usize, [out, deep]: [usize; 2]) -> Result<Self, Damaged> {
        let wide = GROUPS[group].0;
        let cells = pack.table(out * deep * wide)?;
        let table = Table::new([out, deep * wide], |to, from| {
            cells[(to * deep + from % deep) * wide + from / deep]
        });
        Ok(Self { table, plus: pack.numbers(out)?, group })
    }

    pub fn out(&self) -> usize {
        self.table.out
    }

    /// Hace la altura `to` del grupo.
    pub fn pass(&self, input: &Sound, to: usize, out: &mut [f32]) {
        let (wide, jump) = GROUPS[self.group];
        let borders = borders(input.high);
        let (from, end) = (borders[self.group], borders[self.group + 1]);
        let missing =
            if jump == 1 { wide - 1 } else { (end - from).next_multiple_of(jump) - (end - from) };
        let deep = input.deep;
        let mut seen = vec![0.0; input.long * deep * wide];
        for n in 0..wide {
            // Lo que está fuera del grupo no se mira.
            let Some(high) = (from + to * jump + n).checked_sub(missing / 2) else { continue };
            if !(from..end).contains(&high) {
                continue;
            }
            let rows = seen.chunks_exact_mut(deep * wide).zip(input.row(high).chunks_exact(deep));
            for (seen, cells) in rows {
                seen[n * deep..][..deep].copy_from_slice(cells);
            }
        }
        out.fill(0.0);
        self.table.add(&seen, out);
        shift(out, &self.plus);
    }
}

/// Al revés: de cada altura de un grupo saca varias.
pub struct Split {
    /// Una por cada lugar que puede tocarle entre dos de las que entran.
    tables: Vec<Table>,
    plus: Vec<f32>,
    group: usize,
}

impl Split {
    pub fn read(pack: &mut Pack, group: usize, [out, deep]: [usize; 2]) -> Result<Self, Damaged> {
        let (wide, jump) = GROUPS[group];
        let cells = pack.table(deep * out * wide)?;
        let many = wide.div_ceil(jump);
        let tables = (0..jump).map(|place| {
            Table::new([out, deep * many], |to, from| {
                // La de más abajo llega con el final de lo suyo.
                let reach = place + (many - 1 - from / deep) * jump;
                cells[(from % deep * out + to) * wide + reach]
            })
        });
        Ok(Self { tables: tables.collect(), plus: pack.numbers(out)?, group })
    }

    pub fn out(&self) -> usize {
        self.plus.len()
    }

    /// Hace las alturas de su grupo. En `input` están las de los tres, una atrás de la otra.
    pub fn pass(&self, input: &Sound, out: &mut Sound) {
        let (wide, jump) = GROUPS[self.group];
        let (borders, shorter) = (borders(out.high), shorter(out.high));
        let from: usize = shorter[..self.group].iter().sum();
        let count = shorter[self.group];
        let (first, end) = (borders[self.group], borders[self.group + 1]);
        let extra = (count - 1) * jump + wide - (end - first);
        let deep = input.deep;
        let many = wide.div_ceil(jump);
        let mut seen = vec![0.0; input.long * deep * many];
        for high in first..end {
            let at = high - first + extra / 2;
            for n in 0..many {
                let near = (at / jump + n).checked_sub(many - 1).filter(|near| *near < count);
                let near = near.map(|near| input.row(from + near));
                for (at, seen) in seen.chunks_exact_mut(deep * many).enumerate() {
                    let seen = &mut seen[n * deep..][..deep];
                    match near {
                        Some(row) => seen.copy_from_slice(&row[at * deep..][..deep]),
                        None => seen.fill(0.0),
                    }
                }
            }
            let row = out.row_mut(high);
            row.fill(0.0);
            self.tables[at % jump].add(&seen, row);
            shift(row, &self.plus);
        }
    }
}

/// Recorre algo de punta a punta acordándose de lo que vio.
struct Memory {
    fresh: Table,
    held: Table,
    plus: Vec<f32>,
    said: Table,
    back: bool,
}

/// Cuántas filas recorre a la vez.
const MANY: usize = 64;

impl Memory {
    fn read(pack: &mut Pack, deep: usize, held: usize, back: bool) -> Result<Self, Damaged> {
        Ok(Self {
            fresh: Table::read(pack, [held * 4, deep])?,
            held: Table::read(pack, [held * 4, held])?,
            plus: pack.numbers(held * 4)?,
            said: Table::read(pack, [deep, held])?,
            back,
        })
    }

    /// Camina por las filas de `seen`, y a las de `out` les suma lo que fue pensando.
    fn pass(&self, seen: &Sound, out: &mut Sound) {
        let (deep, held) = (self.fresh.wide, self.held.wide);
        let mut kept = vec![0.0; MANY * held];
        let mut last = vec![0.0; MANY * held];
        let mut gates = vec![0.0; MANY * held * 4];
        for from in (0..seen.long).step_by(MANY) {
            let count = MANY.min(seen.long - from);
            let (kept, last) = (&mut kept[..count * held], &mut last[..count * held]);
            let gates = &mut gates[..count * held * 4];
            kept.fill(0.0);
            last.fill(0.0);
            for n in 0..seen.high {
                let step = if self.back { seen.high - 1 - n } else { n };
                let some = from * deep..(from + count) * deep;
                gates.fill(0.0);
                self.fresh.add(&seen.row(step)[some.clone()], gates);
                self.held.add(last, gates);
                shift(gates, &self.plus);
                let rows = kept.chunks_exact_mut(held).zip(last.chunks_exact_mut(held));
                for ((kept, last), gates) in rows.zip(gates.chunks_exact(held * 4)) {
                    remember(kept, last, gates);
                }
                self.said.add(last, &mut out.row_mut(step)[some]);
            }
        }
    }
}

/// Decide cuánto toma de lo nuevo, cuánto guarda de lo que tenía y cuánto dice.
fn remember(kept: &mut [f32], last: &mut [f32], gates: &[f32]) {
    let held = kept.len();
    let (take, rest) = gates.split_at(held);
    let (keep, rest) = rest.split_at(held);
    let (new, say) = rest.split_at(held);
    let cells = kept.chunks_exact_mut(4).zip(last.chunks_exact_mut(4));
    let gates = take.chunks_exact(4).zip(keep.chunks_exact(4));
    let gates = gates.zip(new.chunks_exact(4).zip(say.chunks_exact(4)));
    for ((kept, last), ((take, keep), (new, say))) in cells.zip(gates) {
        let now = open(four(keep)) * four(kept) + open(four(take)) * turn(four(new));
        put(kept, now);
        put(last, open(four(say)) * turn(now));
    }
}

/// Una ida y una vuelta por las filas.
pub struct Walk {
    level: Level,
    ways: [Memory; 2],
    plus: Vec<f32>,
}

impl Walk {
    pub fn read(pack: &mut Pack, deep: usize) -> Result<Self, Damaged> {
        Ok(Self {
            level: Level::read(pack, deep)?,
            ways: [Memory::read(pack, deep, deep, false)?, Memory::read(pack, deep, deep, true)?],
            plus: pack.numbers(deep)?,
        })
    }

    pub fn pass(&self, sound: &mut Sound) {
        let Sound { high, long, deep, .. } = *sound;
        let mut seen = Sound { high, long, deep, data: sound.data.clone() };
        self.level.pass(&mut seen.data);
        for way in &self.ways {
            way.pass(&seen, sound);
        }
        shift(&mut sound.data, &self.plus);
    }
}

pub fn bend_all(data: &mut [f32]) {
    each(data, bend);
}
