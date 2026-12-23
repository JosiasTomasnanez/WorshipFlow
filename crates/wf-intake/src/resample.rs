//! Pasa audio de una frecuencia a otra, de a pedazos.
//!
//! El cuadro N del resultado cae exactamente en su momento: dos pistas de una canción grabadas a
//! distinta frecuencia quedan juntas después de pasar por acá.

use std::f64::consts::PI;

/// Cuadros que se miran a cada lado para que no se note: se conserva todo hasta los 19 kHz.
pub(crate) const FINE: usize = 48;
/// Alcanza para reconocer un tempo o un tono.
pub(crate) const ROUGH: usize = 8;

/// Se corta un poco antes del límite de la frecuencia nueva: lo que lo pasa volvería como ruido.
const ROLLOFF: f64 = 0.948;
/// Forma de la ventana de Kaiser: lo que tiene que desaparecer queda 80 dB abajo.
const BETA: f64 = 8.0;
/// Las cuentas van de a ocho, que es como las hace más rápido un celular.
const LANES: usize = 8;

pub(crate) struct Resampler {
    up: u64,
    down: u64,
    taps: usize,
    /// Un filtro por cada lugar entre dos cuadros donde puede caer uno nuevo.
    filters: Vec<f32>,
    /// Lo último que entró, un canal por lista.
    recent: Vec<Vec<f32>>,
    /// Qué cuadro de la entrada está primero en `recent`.
    first: i64,
    given: u64,
    made: u64,
}

impl Resampler {
    pub(crate) fn new(from: u32, to: u32, channels: usize, reach: usize) -> Self {
        let common = gcd(from, to).max(1);
        let (up, down) = (u64::from(to / common), u64::from(from / common));
        // Al bajar la frecuencia hay que mirar más lejos.
        let narrow = (f64::from(to) / f64::from(from)).min(1.0);
        let taps = ((reach as f64 / narrow).ceil() as usize * 2).next_multiple_of(LANES);
        let half = (taps / 2) as i64;
        let cutoff = narrow * ROLLOFF;
        let mut filters = Vec::with_capacity(up as usize * taps);
        for phase in 0..up {
            let between = phase as f64 / up as f64;
            let weights: Vec<f64> = (0..taps as i64)
                .map(|tap| {
                    let distance = (tap - half + 1) as f64 - between;
                    cutoff * sinc(cutoff * distance) * kaiser(distance / half as f64)
                })
                .collect();
            // Un sonido parejo tiene que salir igual de fuerte, caiga donde caiga.
            let total: f64 = weights.iter().sum();
            filters.extend(weights.iter().map(|weight| (weight / total) as f32));
        }
        // Antes del primer cuadro hay silencio.
        let recent = vec![vec![0.0; taps / 2 - 1]; channels];
        Self { up, down, taps, filters, recent, first: 1 - half, given: 0, made: 0 }
    }

    /// Recibe audio entrelazado y agrega a `out` lo que ya se puede calcular.
    pub(crate) fn push(&mut self, samples: &[f32], out: &mut Vec<f32>) {
        let channels = self.recent.len();
        for (channel, lane) in self.recent.iter_mut().enumerate() {
            lane.extend(samples.iter().skip(channel).step_by(channels));
        }
        self.given += (samples.len() / channels) as u64;
        self.make(u64::MAX, out);
    }

    /// Lo que quedaba por salir, con silencio después del último cuadro.
    pub(crate) fn finish(&mut self, out: &mut Vec<f32>) {
        for lane in &mut self.recent {
            lane.resize(lane.len() + self.taps, 0.0);
        }
        self.make((self.given * self.up).div_ceil(self.down), out);
    }

    fn make(&mut self, until: u64, out: &mut Vec<f32>) {
        let half = (self.taps / 2) as i64;
        let have = self.first + self.recent[0].len() as i64;
        while self.made < until {
            let place = self.made * self.down;
            let near = (place / self.up) as i64;
            if near + half >= have {
                break;
            }
            let from = (near - half + 1 - self.first) as usize;
            let phase = (place % self.up) as usize * self.taps;
            let filter = &self.filters[phase..phase + self.taps];
            out.extend(self.recent.iter().map(|lane| dot(&lane[from..from + self.taps], filter)));
            self.made += 1;
        }
        let next = (self.made * self.down / self.up) as i64 - half + 1;
        let used = (next - self.first).clamp(0, self.recent[0].len() as i64);
        for lane in &mut self.recent {
            lane.drain(..used as usize);
        }
        self.first += used;
    }
}

fn dot(samples: &[f32], filter: &[f32]) -> f32 {
    let mut sums = [0.0_f32; LANES];
    for (left, right) in samples.chunks_exact(LANES).zip(filter.chunks_exact(LANES)) {
        for lane in 0..LANES {
            sums[lane] += left[lane] * right[lane];
        }
    }
    sums.iter().sum()
}

fn sinc(x: f64) -> f64 {
    if x == 0.0 {
        1.0
    } else {
        (PI * x).sin() / (PI * x)
    }
}

fn kaiser(x: f64) -> f64 {
    bessel(BETA * (1.0 - x * x).max(0.0).sqrt()) / bessel(BETA)
}

/// La función de Bessel que da forma a la ventana.
fn bessel(x: f64) -> f64 {
    let (mut sum, mut term) = (1.0, 1.0);
    for n in 1..40 {
        term *= (x / 2.0 / f64::from(n)).powi(2);
        sum += term;
    }
    sum
}

fn gcd(a: u32, b: u32) -> u32 {
    if b == 0 {
        a
    } else {
        gcd(b, a % b)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::TAU;

    fn tone(rate: u32, hertz: f64, frames: usize) -> Vec<f32> {
        (0..frames)
            .map(|n| (0.5 * (TAU * hertz * n as f64 / f64::from(rate)).sin()) as f32)
            .collect()
    }

    fn convert(samples: &[f32], from: u32, to: u32, chunk: usize) -> Vec<f32> {
        let mut resampler = Resampler::new(from, to, 1, FINE);
        let mut out = Vec::new();
        for part in samples.chunks(chunk) {
            resampler.push(part, &mut out);
        }
        resampler.finish(&mut out);
        out
    }

    /// Lo que se aparta de un tono perfecto, en decibeles, lejos de las puntas.
    fn error(out: &[f32], rate: u32, hertz: f64) -> f64 {
        let ideal = tone(rate, hertz, out.len());
        let middle = 2000..out.len() - 2000;
        let worst = middle.map(|n| (out[n] - ideal[n]).abs()).fold(0.0, f32::max);
        20.0 * f64::from(worst.max(1e-9)).log10()
    }

    #[test]
    fn every_frame_lands_on_its_moment() {
        for (from, to) in [
            (48_000, 44_100),
            (44_100, 48_000),
            (96_000, 48_000),
            (22_050, 44_100),
            (32_000, 48_000),
        ] {
            for hertz in [55.0, 997.0, 9000.0] {
                let out = convert(&tone(from, hertz, from as usize), from, to, 4096);
                assert_eq!(out.len(), to as usize, "{from} a {to}");
                let off = error(&out, to, hertz);
                assert!(off < -66.0, "{from} a {to}, {hertz} Hz: {off:.0} dB");
            }
        }
    }

    #[test]
    fn what_does_not_fit_disappears() {
        // 23 kHz existe a 48 kHz, pero a 44,1 volvería como un pitido de 21,1.
        let out = convert(&tone(48_000, 23_000.0, 48_000), 48_000, 44_100, 1000);
        let loudest = out[2000..40_000].iter().fold(0.0_f32, |max, x| max.max(x.abs()));
        assert!(loudest < 0.0002, "{loudest}");
    }

    #[test]
    fn the_pieces_do_not_matter() {
        let samples = tone(48_000, 440.0, 30_000);
        let whole = convert(&samples, 48_000, 44_100, 30_000);
        for chunk in [1, 7, 480, 4097] {
            assert!(convert(&samples, 48_000, 44_100, chunk) == whole, "de a {chunk}");
        }
    }

    #[test]
    fn keeps_each_side_apart() {
        let left = tone(48_000, 440.0, 9600);
        let both: Vec<f32> = left.iter().flat_map(|x| [*x, 0.25]).collect();
        let mut resampler = Resampler::new(48_000, 44_100, 2, FINE);
        let mut out = Vec::new();
        resampler.push(&both, &mut out);
        resampler.finish(&mut out);
        assert_eq!(out.len(), 8820 * 2);
        let right = out[4001..12_000].iter().step_by(2);
        assert!(right.into_iter().all(|x| (x - 0.25).abs() < 1e-4));
    }
}
