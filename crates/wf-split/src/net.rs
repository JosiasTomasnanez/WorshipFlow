//! La red que separa. Mira once segundos de la canción desarmada en alturas. Las junta tres veces, los agudos mucho más
//! que los graves, para entender el conjunto. Después lo recorre de grave a agudo y de principio a fin, seis veces, y
//! se acuerda de lo que vio. Al final las vuelve a separar, y cada una dice qué tiene de cada parte.
//!
//! La forma es la de SCNet, de Weinan Tong y otros, que publicaron lo que aprendió con licencia libre. El código es
//! nuestro.

use rustfft::num_complex::Complex;
use rustfft::FftPlanner;

use crate::layers::{bend_all, shorter, spread, Around, Join, Sound, Split, Touch, Walk, GROUPS};
use crate::pack::{Damaged, Pack};
use crate::spectrum::{Spectrum, HOP};

/// Cuántos cuadros mira de una vez: once segundos. La cuenta de instantes tiene que dar par.
pub const LOOK: usize = 473 * HOP;
/// Los dos lados.
pub const SIDES: usize = 2;
/// Voz, batería y bajo. Lo demás es lo que queda.
pub const KNOWN: usize = 3;

/// Cuántos números hay de cada punto después de cada vez que se juntan las alturas.
const LAYERS: [usize; 3] = [32, 64, 128];
/// Cuántas veces mira de cerca cada grupo: a los graves, más.
const TOUCHES: [usize; 3] = [3, 2, 1];
const PATHS: usize = 6;
/// Lo que entra y lo que sale: dos números por lado.
const INPUT: usize = SIDES * 2;
const OUTPUT: usize = KNOWN * SIDES * 2;

/// Qué parte del trabajo es cada tramo: juntar, cada recorrida y separar.
const WORK: [f32; 3] = [0.03, 0.065, 0.0633];

struct Down {
    joins: Vec<Join>,
    touches: Vec<Vec<Touch>>,
    around: Around,
}

struct Up {
    around: Around,
    splits: Vec<Split>,
}

pub struct Net {
    downs: Vec<Down>,
    paths: Vec<[Walk; 2]>,
    ups: Vec<Up>,
    spectrum: Spectrum,
}

impl Net {
    pub fn open(file: &[u8]) -> Result<Self, Damaged> {
        let mut pack = Pack::open(file)?;
        let mut downs = Vec::new();
        let mut deep = INPUT;
        for out in LAYERS {
            let mut joins = Vec::new();
            let mut touches = Vec::new();
            for (group, count) in TOUCHES.into_iter().enumerate() {
                joins.push(Join::read(&mut pack, group, [out, deep])?);
                let some = (0..count).map(|_| Touch::read(&mut pack, out));
                touches.push(some.collect::<Result<_, _>>()?);
            }
            downs.push(Down { joins, touches, around: Around::read(&mut pack, [out, out])? });
            deep = out;
        }
        let mut paths = Vec::new();
        for n in 0..PATHS {
            // Una vez de cada dos recorre las vueltas en lugar de los momentos, que son el doble de números.
            let deep = deep * (n % 2 + 1);
            paths.push([Walk::read(&mut pack, deep)?, Walk::read(&mut pack, deep)?]);
        }
        let mut ups = Vec::new();
        for out in [LAYERS[1], LAYERS[0], OUTPUT] {
            let around = Around::read(&mut pack, [deep * 2, deep])?;
            let splits = (0..GROUPS.len()).map(|group| Split::read(&mut pack, group, [out, deep]));
            ups.push(Up { around, splits: splits.collect::<Result<_, _>>()? });
            deep = out;
        }
        pack.finish()?;
        Ok(Self { downs, paths, ups, spectrum: Spectrum::new() })
    }

    /// Mira un pedazo, con los lados entrelazados, y saca de ahí la voz, la batería y el bajo, en ese orden y también
    /// entrelazados. El pedazo es de `LOOK` cuadros, o de cualquier cantidad impar de instantes. `told` se entera de
    /// cuánto va, de 0 a 1.
    pub fn look(&self, sound: &[f32], told: &mut dyn FnMut(f32)) -> Vec<f32> {
        let mut done = 0.0;
        let mut told = |part: f32| {
            done += part;
            told(done.min(1.0));
        };
        let mut now = self.spectrum.apart(sound);
        // Lo lleva a un tamaño parejo, y al final lo devuelve al suyo.
        let (center, size) = spread(&now.data);
        let (center, size) = (center as f32, size.sqrt() as f32 + 1e-5);
        now.data.iter_mut().for_each(|cell| *cell = (*cell - center) / size);

        let mut seen = Vec::new();
        for down in &self.downs {
            let high = now.high;
            let near = down.near(&now);
            // Lo que ya no hace falta se suelta enseguida: en un celu, cada uno de estos es una buena parte de la memoria.
            drop(now);
            now = down.around.pass(&near);
            seen.push((near, high));
            told(WORK[0]);
        }
        for paths in self.paths.chunks_exact(2) {
            let long = now.long;
            now = along(&paths[0], now, &mut told, to_waves);
            now = along(&paths[1], now, &mut told, |sound| from_waves(sound, long));
        }
        for up in &self.ups {
            let (near, high) = seen.pop().expect("hay una por cada vez que se juntó");
            now.data.iter_mut().zip(&near.data).for_each(|(cell, near)| *cell += near);
            drop(near);
            let made = up.around.gated(&now);
            drop(now);
            now = Sound::new(high, made.long, up.splits[0].out());
            for split in &up.splits {
                split.pass(&made, &mut now);
            }
            told(WORK[2]);
        }
        now.data.iter_mut().for_each(|cell| *cell = *cell * size + center);
        self.spectrum.together(&now)
    }
}

impl Down {
    /// Junta las alturas y mira de cerca cada una.
    fn near(&self, input: &Sound) -> Sound {
        let shorter = shorter(input.high);
        let mut out = Sound::new(shorter.iter().sum(), input.long, self.joins[0].out());
        let mut at = 0;
        for ((join, touches), count) in self.joins.iter().zip(&self.touches).zip(shorter) {
            for to in 0..count {
                let row = out.row_mut(at);
                join.pass(input, to, row);
                touches.iter().for_each(|touch| touch.pass(row));
                bend_all(row);
                at += 1;
            }
        }
        out
    }
}

/// Recorre de grave a agudo y después de principio a fin.
fn along(
    [up, on]: &[Walk; 2],
    mut sound: Sound,
    told: &mut dyn FnMut(f32),
    then: impl Fn(&Sound) -> Sound,
) -> Sound {
    up.pass(&mut sound);
    told(WORK[1]);
    let mut turned = sound.turned();
    drop(sound);
    on.pass(&mut turned);
    told(WORK[1]);
    then(&turned)
}

type Point = Complex<f32>;

/// Para cada altura, cambia los momentos por cada cuánto se repite algo: así ve de una vez lo que vuelve cada tanto. Los
/// momentos vienen en el lugar de las alturas.
fn to_waves(turned: &Sound) -> Sound {
    let Sound { high: long, long: high, deep, .. } = *turned;
    let scale = 0.5 / (long as f32).sqrt();
    let turn = FftPlanner::new().plan_fft_forward(long);
    let mut points = vec![Point::default(); long];
    let mut out = Sound::new(high, long / 2 + 1, deep * 2);
    for height in 0..high {
        // De a dos en una sola cuenta, que se separan por simetría.
        for two in (0..deep).step_by(2) {
            for (at, point) in points.iter_mut().enumerate() {
                let cells = &turned.row(at)[height * deep + two..];
                *point = Point::new(cells[0], cells[1]);
            }
            turn.process(&mut points);
            for (at, cells) in out.row_mut(height).chunks_exact_mut(deep * 2).enumerate() {
                let (here, there) = (points[at], points[(long - at) % long].conj());
                let (sum, rest) = ((here + there) * scale, (here - there) * scale);
                (cells[two], cells[two + 1]) = (sum.re, rest.im);
                (cells[deep + two], cells[deep + two + 1]) = (sum.im, -rest.re);
            }
        }
    }
    out
}

/// Vuelve a los `long` momentos.
fn from_waves(turned: &Sound, long: usize) -> Sound {
    let high = turned.long;
    let deep = turned.deep / 2;
    let scale = 1.0 / (long as f32).sqrt();
    let turn = FftPlanner::new().plan_fft_inverse(long);
    let mut points = vec![Point::default(); long];
    let mut out = Sound::new(high, long, deep);
    for height in 0..high {
        for two in (0..deep).step_by(2) {
            for at in 0..turned.high {
                let cells = &turned.row(at)[height * deep * 2..];
                let mut first = Point::new(cells[two], cells[deep + two]);
                let mut second = Point::new(cells[two + 1], cells[deep + two + 1]);
                if at == 0 || at * 2 == long {
                    (first.im, second.im) = (0.0, 0.0);
                }
                let turn = Point::new(0.0, 1.0);
                points[(long - at) % long] = first.conj() + second.conj() * turn;
                points[at] = first + second * turn;
            }
            turn.process(&mut points);
            for (cells, point) in out.row_mut(height).chunks_exact_mut(deep).zip(&points) {
                (cells[two], cells[two + 1]) = (point.re * scale, point.im * scale);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const BUILT: &str =
        concat!(env!("CARGO_MANIFEST_DIR"), "/../../apps/web/src/audio/wasm/split-net.bin");

    fn built() -> Vec<u8> {
        std::fs::read(BUILT).expect("falta `npm run wasm`")
    }

    #[test]
    fn the_waves_go_there_and_back() {
        for long in [8, 474] {
            let mut sound = Sound::new(long, 3, 4);
            for (n, cell) in sound.data.iter_mut().enumerate() {
                *cell = ((n * 37) % 101) as f32 / 50.0 - 1.0;
            }
            let waves = to_waves(&sound);
            assert_eq!((waves.high, waves.long, waves.deep), (3, long / 2 + 1, 8));
            let back = from_waves(&waves.turned(), long).turned();
            for (back, cell) in back.data.iter().zip(&sound.data) {
                assert!((back - cell).abs() < 1e-5, "{long}: {back} {cell}");
            }
        }
    }

    /// Lo que contesta la red original, en PyTorch y sin achicar, a un sonido inventado: uno de cada 61 cuadros.
    #[test]
    fn answers_what_the_original_does() {
        let net = Net::open(&built()).unwrap();
        let wave = |n: usize, [low, high, sweep]: [f64; 3]| {
            let n = n as f64;
            let far = (n * high).sin() * (n * 0.0011).sin();
            (0.3 * (n * low).sin() + 0.2 * far + 0.1 * (n * n * sweep).sin()) as f32
        };
        let sound: Vec<f32> = (0..7 * HOP)
            .flat_map(|n| [wave(n, [0.011, 0.171, 3.1e-5]), wave(n, [0.0147, 0.093, 5.3e-5])])
            .collect();
        let mut told = Vec::new();
        let made = net.look(&sound, &mut |part| told.push(part));
        assert_eq!(made.len(), sound.len() * KNOWN);
        assert!(told.windows(2).all(|two| two[0] < two[1]) && told[told.len() - 1] == 1.0);
        let wanted: Vec<f32> = include_str!("answers.txt")
            .split_whitespace()
            .map(|cell| cell.parse().expect("es un número"))
            .collect();
        let made = made.chunks_exact(KNOWN * SIDES).step_by(61).flatten();
        let (mut all, mut off) = (0.0, 0.0);
        for (made, wanted) in made.zip(&wanted) {
            all += wanted * wanted;
            off += (made - wanted).powi(2);
        }
        let alike = 10.0 * (all / off).log10();
        // Esa diferencia es de achicarla: en PyTorch, con los números achicados, da lo mismo.
        assert!(alike > 26.0, "{alike}");
    }

    #[test]
    fn refuses_a_file_that_is_not_whole() {
        let mut file = built();
        file.push(0);
        assert!(Net::open(&file).is_err());
        file.truncate(file.len() - 2);
        assert!(Net::open(&file).is_err());
        assert!(Net::open(b"otra cosa").is_err());
    }
}
