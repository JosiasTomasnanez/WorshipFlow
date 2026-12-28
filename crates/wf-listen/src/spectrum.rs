//! De qué notas está hecho un pedacito de sonido.

use std::f32::consts::TAU;
use std::sync::Arc;

use rustfft::num_complex::Complex;
use rustfft::{Fft, FftPlanner};

pub struct Spectrum {
    fft: Arc<dyn Fft<f32>>,
    window: Vec<f32>,
    work: Vec<Complex<f32>>,
    scratch: Vec<Complex<f32>>,
    size: usize,
}

impl Spectrum {
    /// Mira de a `long` muestras. `size` es de cuántas hace la cuenta: con más, separa mejor las notas.
    pub fn new(long: usize, size: usize) -> Self {
        let fft = FftPlanner::new().plan_fft_forward(size);
        let window = (0..long)
            .map(|n| 0.5 - 0.5 * (TAU * (n as f32 + 0.5) / long as f32).cos())
            .collect::<Vec<_>>();
        let scratch = vec![Complex::default(); fft.get_inplace_scratch_len()];
        Self { fft, window, work: vec![Complex::default(); size], scratch, size }
    }

    /// La potencia de cada frecuencia, desde `from`. Lo que cae afuera del sonido es silencio.
    pub fn power(&mut self, sound: &[f32], from: isize, power: &mut Vec<f32>) {
        self.work.fill(Complex::default());
        for (n, (cell, weight)) in self.work.iter_mut().zip(&self.window).enumerate() {
            let at = from + n as isize;
            let sample = usize::try_from(at).ok().and_then(|at| sound.get(at)).unwrap_or(&0.0);
            cell.re = sample * weight;
        }
        self.fft.process_with_scratch(&mut self.work, &mut self.scratch);
        power.clear();
        power.extend(self.work[..self.size / 2].iter().map(Complex::norm_sqr));
    }
}

/// Junta las frecuencias en bandas parejas para el oído, entre dos alturas. Devuelve dónde empieza cada una.
pub fn bands(count: usize, (low, high): (f32, f32), rate: u32, size: usize) -> Vec<usize> {
    let cell = |hertz: f32| (hertz * size as f32 / rate as f32).round() as usize;
    let mut edges: Vec<usize> =
        (0..=count).map(|n| cell(low * (high / low).powf(n as f32 / count as f32))).collect();
    for n in 1..edges.len() {
        edges[n] = edges[n].max(edges[n - 1] + 1);
    }
    edges
}
