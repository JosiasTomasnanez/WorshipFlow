//! De qué está hecho el sonido en cada instante: cuánto hay de cada altura. Y el camino de vuelta.

use std::sync::Arc;

use rustfft::num_complex::Complex;
use rustfft::{Fft, FftPlanner};

use crate::layers::Sound;

/// Cuántos cuadros se miran por instante, y cada cuántos hay uno.
const WINDOW: usize = 4096;
pub const HOP: usize = 1024;
/// Cuántas alturas hay: hasta lo más agudo que entra en la grabación.
const HEIGHTS: usize = WINDOW / 2 + 1;
/// Los dos lados. De cada altura hay dos números por lado: van juntos, y entre los dos dicen también cuándo.
const SIDES: usize = 2;
const TWO: usize = SIDES * 2;
/// Para que un instante no dé números más grandes que el sonido.
const SCALE: f32 = 1.0 / 64.0;

type Point = Complex<f32>;

pub struct Spectrum {
    there: Arc<dyn Fft<f32>>,
    back: Arc<dyn Fft<f32>>,
}

impl Spectrum {
    pub fn new() -> Self {
        let mut planner = FftPlanner::new();
        Self { there: planner.plan_fft_forward(WINDOW), back: planner.plan_fft_inverse(WINDOW) }
    }

    /// Desarma un sonido de dos lados, entrelazados. El primer instante es el del primer cuadro.
    pub fn apart(&self, sound: &[f32]) -> Sound {
        let frames = sound.len() / SIDES;
        let long = frames / HOP + 1;
        let mut out = Sound::new(HEIGHTS, long, TWO);
        let mut points = vec![Point::default(); WINDOW];
        for at in 0..long {
            for (n, point) in points.iter_mut().enumerate() {
                // Antes del principio y después del final se lo ve como en un espejo.
                let near = (at * HOP + n).abs_diff(WINDOW / 2);
                let frame = if near < frames { near } else { (frames - 1) * 2 - near };
                *point = Point::new(sound[frame * SIDES], sound[frame * SIDES + 1]);
            }
            // Los dos lados van en una sola cuenta, y se separan por simetría.
            self.there.process(&mut points);
            for height in 0..HEIGHTS {
                let (here, there) = (points[height], points[(WINDOW - height) % WINDOW].conj());
                let (sum, rest) = ((here + there) * 0.5 * SCALE, (here - there) * 0.5 * SCALE);
                out.data[(height * long + at) * TWO..][..TWO]
                    .copy_from_slice(&[sum.re, sum.im, rest.im, -rest.re]);
            }
        }
        out
    }

    /// Rearma varios sonidos de dos lados a la vez. Salen entrelazados: primero los dos lados de uno, después los de otro.
    pub fn together(&self, sounds: &Sound) -> Vec<f32> {
        let count = sounds.deep / TWO;
        let long = sounds.long;
        let frames = (long - 1) * HOP;
        let wide = count * SIDES;
        let mut out = vec![0.0; frames * wide];
        let mut points = vec![Point::default(); WINDOW];
        let half = WINDOW / 2;
        for which in 0..count {
            for at in 0..long {
                for height in 0..HEIGHTS {
                    let cells = &sounds.data[(height * long + at) * sounds.deep + which * TWO..];
                    let mut left = Point::new(cells[0], cells[1]);
                    let mut right = Point::new(cells[2], cells[3]);
                    if height == 0 || height == half {
                        // Acá no hay cuándo.
                        (left.im, right.im) = (0.0, 0.0);
                    }
                    let turn = Point::new(0.0, 1.0);
                    points[(WINDOW - height) % WINDOW] = left.conj() + right.conj() * turn;
                    points[height] = left + right * turn;
                }
                self.back.process(&mut points);
                let first = at * HOP;
                for (n, point) in points.iter().enumerate() {
                    let Some(frame) = (first + n).checked_sub(half).filter(|n| *n < frames) else {
                        continue;
                    };
                    let cells = &mut out[frame * wide + which * SIDES..][..SIDES];
                    cells[0] += point.re * SCALE;
                    cells[1] += point.im * SCALE;
                }
            }
        }
        // Cada cuadro lo vieron cuatro instantes. En las puntas, tres.
        for (frame, cells) in out.chunks_exact_mut(wide).enumerate() {
            let edge = frame < HOP || frame >= frames - HOP;
            let seen = if edge { 3.0 } else { 4.0 };
            cells.iter_mut().for_each(|cell| *cell /= seen);
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_is_taken_apart_comes_back_the_same_from_the_first_frame_to_the_last() {
        let wave =
            |n: usize, step: f32| ((n as f32 * step).sin() + (n as f32 * step * 7.3).sin()) * 0.3;
        for long in [5, 12] {
            let sound: Vec<f32> =
                (0..long * HOP).flat_map(|n| [wave(n, 0.021), wave(n, 0.034)]).collect();
            let spectrum = Spectrum::new();
            let apart = spectrum.apart(&sound);
            assert_eq!((apart.high, apart.long, apart.deep), (2049, long + 1, 4));
            // Dos veces el mismo, con los lados cambiados en el segundo.
            let mut both = Sound::new(apart.high, apart.long, 8);
            for (both, one) in both.data.chunks_exact_mut(8).zip(apart.data.chunks_exact(4)) {
                both.copy_from_slice(&[
                    one[0], one[1], one[2], one[3], one[2], one[3], one[0], one[1],
                ]);
            }
            let out = spectrum.together(&both);
            assert_eq!(out.len(), sound.len() * 2);
            for (n, (out, frame)) in out.chunks_exact(4).zip(sound.chunks_exact(2)).enumerate() {
                let wanted = [frame[0], frame[1], frame[1], frame[0]];
                let off = out.iter().zip(wanted).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
                assert!(off < 1e-5, "{n}: {off}");
            }
        }
    }
}
