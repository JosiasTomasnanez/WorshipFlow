//! Qué tan fuerte se oye algo, que no es lo mismo que qué tan alto llega: el oído nota mucho menos los
//! graves. Son las cuentas de la norma con la que se nivelan la radio y la televisión (ITU-R BS.1770).

use std::f64::consts::PI;
use std::ops::Range;

use crate::effects::Biquad;

/// El filtro que imita al oído.
struct Ear([Biquad; 2]);

impl Ear {
    fn new(rate: f64) -> Self {
        // La cabeza refuerza los agudos.
        let (k, q) = ((PI * 1_681.974_450_955_533 / rate).tan(), 0.707_175_236_955_419_6);
        let high = 10_f64.powf(3.999_843_853_973_347 / 20.0);
        let band = high.powf(0.499_666_774_154_541_6);
        let scale = 1.0 + k / q + k * k;
        let head = Biquad::from(
            [high + band * k / q + k * k, 2.0 * (k * k - high), high - band * k / q + k * k]
                .map(|value| value / scale),
            [2.0 * (k * k - 1.0) / scale, (1.0 - k / q + k * k) / scale],
        );
        // Y lo muy grave casi no se oye.
        let (k, q) = ((PI * 38.135_470_876_024_44 / rate).tan(), 0.500_327_037_323_877_3);
        let scale = 1.0 + k / q + k * k;
        let low = Biquad::from(
            [1.0, -2.0, 1.0],
            [2.0 * (k * k - 1.0) / scale, (1.0 - k / q + k * k) / scale],
        );
        Self([head, low])
    }

    fn next(&mut self, sample: f32) -> f32 {
        let [head, low] = &mut self.0;
        low.next(head.next(sample))
    }
}

/// Cuánto se oye ese pedazo, como si sonara parejo.
pub fn loudness(sides: &[Vec<f32>], rate: f64, range: Range<usize>) -> f32 {
    let mut power = 0.0_f64;
    for side in sides {
        let mut ear = Ear::new(rate);
        let end = range.end.min(side.len());
        for (at, &sample) in side[..end].iter().enumerate() {
            let heard = ear.next(sample);
            if at >= range.start {
                power += f64::from(heard * heard);
            }
        }
    }
    let frames = range.len().max(1) * sides.len().max(1);
    (power / frames as f64).sqrt() as f32
}

/// Lo que mide un medidor de estudio de una pista en estéreo entrelazado, en LUFS: por ratos de 0,4
/// segundos, sin contar los silencios.
pub fn lufs(samples: &[f32], rate: u32) -> f64 {
    let mut ears = [Ear::new(f64::from(rate)), Ear::new(f64::from(rate))];
    let heard: Vec<f64> = samples
        .chunks_exact(2)
        .map(|frame| {
            let sides = [ears[0].next(frame[0]), ears[1].next(frame[1])];
            f64::from(sides[0]).powi(2) + f64::from(sides[1]).powi(2)
        })
        .collect();
    let (length, step) = (rate as usize * 2 / 5, rate as usize / 10);
    let blocks: Vec<f64> = (0..heard.len().saturating_sub(length))
        .step_by(step)
        .map(|at| heard[at..at + length].iter().sum::<f64>() / length as f64)
        .collect();
    let level = |power: f64| -0.691 + 10.0 * power.max(1e-20).log10();
    let mean = |floor: f64| {
        let kept: Vec<f64> = blocks.iter().copied().filter(|&power| level(power) > floor).collect();
        level(kept.iter().sum::<f64>() / kept.len().max(1) as f64)
    };
    mean(mean(-70.0) - 10.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn agrees_with_the_reference_tone() {
        // La norma dice que un tono de 997 Hz a tope en un solo lado mide -3,01.
        for rate in [44_100, 48_000] {
            let tone: Vec<f32> = (0..rate * 5)
                .flat_map(|n| {
                    let angle = f64::from(n) * 997.0 * std::f64::consts::TAU / f64::from(rate);
                    [angle.sin() as f32, 0.0]
                })
                .collect();
            let measured = lufs(&tone, rate as u32);
            assert!((measured + 3.01).abs() < 0.05, "{rate}: {measured}");
        }
    }
}
