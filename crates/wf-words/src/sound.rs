//! El sonido como lo espera el modelo: cuánto suena en cada altura, cien veces por segundo.

use std::f32::consts::TAU;

use rustfft::num_complex::Complex;
use rustfft::FftPlanner;

/// Alturas que mira.
pub const HEIGHTS: usize = 80;
/// Cuadros por segundo.
pub const FRAMES: usize = 100;
/// El modelo aprendió con esta cantidad de muestras por segundo, y mira de a esta cantidad.
const RATE: f32 = 16_000.0;
const LONG: f32 = 400.0;

/// `frames` cuadros desde el principio, con todas las alturas de cada uno. Si el sonido no alcanza, silencio.
pub fn listen(sound: &[f32], rate: u32, frames: usize) -> Vec<f32> {
    let rate = rate as f32;
    let long = (LONG * rate / RATE).round() as usize;
    let fft = FftPlanner::new().plan_fft_forward(long);
    let window: Vec<f32> =
        (0..long).map(|n| 0.5 - 0.5 * (TAU * n as f32 / long as f32).cos()).collect();
    let heights = heights(rate, long);
    // Con otra cantidad de muestras la suma da otra cosa.
    let same = (LONG / long as f32).powi(2);
    let mut work = vec![Complex::default(); long];
    let mut out = Vec::with_capacity(frames * HEIGHTS);
    for frame in 0..frames {
        let from = (frame as f32 * rate / FRAMES as f32).round() as isize - long as isize / 2;
        for (n, (cell, weight)) in work.iter_mut().zip(&window).enumerate() {
            // Antes del principio va lo que sigue, al revés: así aprendió.
            let at = (from + n as isize).unsigned_abs();
            *cell = Complex::new(sound.get(at).copied().unwrap_or(0.0) * weight, 0.0);
        }
        fft.process(&mut work);
        out.extend(heights.iter().map(|(first, weights)| {
            let sum: f32 = work[*first..]
                .iter()
                .zip(weights)
                .map(|(one, weight)| one.norm_sqr() * weight)
                .sum();
            (sum * same).max(1e-10).log10()
        }));
    }
    let top = out.iter().copied().fold(f32::MIN, f32::max);
    for cell in &mut out {
        *cell = (cell.max(top - 8.0) + 4.0) / 4.0;
    }
    out
}

/// De cada altura, desde qué frecuencia y con cuánto entra cada una. Hasta 1.000 Hz van parejas, y después cada vez
/// más anchas, como oímos.
fn heights(rate: f32, long: usize) -> Vec<(usize, Vec<f32>)> {
    const KNEE: f32 = 1000.0;
    const EVEN: f32 = 200.0 / 3.0;
    let step = 6.4_f32.ln() / 27.0;
    let highest = KNEE / EVEN + (RATE / 2.0 / KNEE).ln() / step;
    let hertz = |n: usize| {
        let place = highest * n as f32 / (HEIGHTS + 1) as f32;
        let above = place - KNEE / EVEN;
        if above > 0.0 {
            KNEE * (step * above).exp()
        } else {
            EVEN * place
        }
    };
    (0..HEIGHTS)
        .map(|n| {
            let (low, middle, high) = (hertz(n), hertz(n + 1), hertz(n + 2));
            let weight = |cell: usize| {
                let at = cell as f32 * rate / long as f32;
                let side = ((at - low) / (middle - low)).min((high - at) / (high - middle));
                side.max(0.0) * 2.0 / (high - low)
            };
            let first = (low * long as f32 / rate) as usize;
            let last = ((high * long as f32 / rate) as usize + 1).min(long / 2);
            (first, (first..=last).map(weight).collect())
        })
        .collect()
}
