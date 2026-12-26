//! De qué está hecho el sonido en cada instante: cuánto hay de cada altura. Y el camino de vuelta.

use std::sync::Arc;

use rustfft::num_complex::Complex;
use rustfft::{Fft, FftPlanner};
use wf_decode::{DecodeError, Source, StemInfo, StemReader};
use wf_stretch::resample::{Resampler, FINE};

/// A esta frecuencia aprendió la red.
pub const RATE: u32 = 44_100;
/// Cuántos cuadros se miran por instante, y cada cuántos hay uno.
pub const WINDOW: usize = 4096;
pub const HOP: usize = 1024;
/// Cuántas alturas distingue la red: hasta los 11 kHz.
pub const HEIGHTS: usize = 1024;
/// Antes del primer cuadro hay instantes que ya lo ven: así el principio también se rearma entero.
const BEFORE: usize = WINDOW / HOP - 1;
/// Lo que suman las ventanas encimadas.
const OVERLAPPED: f32 = 1.5;

pub type Point = Complex<f32>;

fn window() -> Vec<f32> {
    let turn = |n: usize| std::f32::consts::TAU * n as f32 / WINDOW as f32;
    (0..WINDOW).map(|n| 0.5 - 0.5 * turn(n).cos()).collect()
}

/// Un instante. Los dos lados van en una sola cuenta, y se separan por simetría.
pub struct Instant {
    both: Vec<Point>,
}

impl Instant {
    pub fn sides(&self, height: usize) -> [Point; 2] {
        let here = self.both[height];
        let there = self.both[(WINDOW - height) % WINDOW].conj();
        let (sum, rest) = ((here + there) * 0.5, (here - there) * 0.5);
        [sum, Point::new(rest.im, -rest.re)]
    }

    /// El mismo instante con cada altura más baja. `kept` dice cuánto queda, de cada lado.
    pub fn with(&self, kept: impl Fn(usize) -> [f32; 2], out: &mut [Point]) {
        let turn = Point::new(0.0, 1.0);
        for height in 0..=WINDOW / 2 {
            let ([left, right], [some_left, some_right]) = (self.sides(height), kept(height));
            let (left, right) = (left * some_left, right * some_right);
            out[(WINDOW - height) % WINDOW] = left.conj() + right.conj() * turn;
            out[height] = left + right * turn;
        }
    }
}

/// Lee una canción de a un instante por vez.
pub struct Ear {
    reader: StemReader,
    change: Option<Resampler>,
    chunk: Vec<f32>,
    /// Lo que se leyó y todavía hace falta, con los dos lados entrelazados.
    ready: Vec<f32>,
    /// Desde dónde empieza el próximo instante.
    from: usize,
    ended: bool,
    window: Vec<f32>,
    turn: Arc<dyn Fft<f32>>,
    now: Instant,
}

impl Ear {
    pub fn open(source: Arc<dyn Source>) -> Result<Self, DecodeError> {
        let reader = StemReader::open(source)?;
        let rate = reader.info().sample_rate;
        Ok(Self {
            change: (rate != RATE).then(|| Resampler::new(rate, RATE, 2, FINE)),
            chunk: vec![0.0; rate as usize * 2],
            ready: vec![0.0; BEFORE * HOP * 2],
            from: 0,
            ended: false,
            window: window(),
            turn: FftPlanner::new().plan_fft_forward(WINDOW),
            now: Instant { both: vec![Point::default(); WINDOW] },
            reader,
        })
    }

    pub fn info(&self) -> StemInfo {
        self.reader.info()
    }

    /// Cuánto va, de 0 a 1, si se sabe cuánto dura.
    pub fn done(&self) -> f32 {
        let total = self.reader.info().frames.unwrap_or(u64::MAX).max(1);
        (self.reader.position() as f32 / total as f32).min(1.0)
    }

    pub fn damaged(&self) -> bool {
        self.reader.damaged()
    }

    /// El que sigue. `None` si la canción ya terminó.
    pub fn next(&mut self) -> Result<Option<&Instant>, DecodeError> {
        while !self.ended && self.ready.len() < (self.from + WINDOW) * 2 {
            self.ready.drain(..self.from * 2);
            self.from = 0;
            let got = self.reader.read(&mut self.chunk)?;
            self.ended = got == 0;
            match &mut self.change {
                Some(change) if self.ended => change.finish(&mut self.ready),
                Some(change) => change.push(&self.chunk[..got * 2], &mut self.ready),
                None => self.ready.extend_from_slice(&self.chunk[..got * 2]),
            }
        }
        let rest = &self.ready[self.from * 2..];
        if rest.is_empty() {
            return Ok(None);
        }
        // Después del final hay silencio.
        let frames = rest.chunks_exact(2).map(|frame| Point::new(frame[0], frame[1]));
        let frames = frames.chain(std::iter::repeat(Point::default()));
        for ((cell, frame), window) in self.now.both.iter_mut().zip(frames).zip(&self.window) {
            *cell = frame * window;
        }
        self.turn.process(&mut self.now.both);
        self.from = (self.from + HOP).min(self.ready.len() / 2);
        Ok(Some(&self.now))
    }
}

/// Rearma el sonido a partir de sus instantes.
pub struct Mouth {
    window: Vec<f32>,
    turn: Arc<dyn Fft<f32>>,
    /// Lo que todavía puede sumar algo.
    open: Vec<f32>,
    skip: usize,
}

impl Mouth {
    pub fn new() -> Self {
        let scale = 1.0 / (OVERLAPPED * WINDOW as f32);
        Self {
            window: window().into_iter().map(|cell| cell * scale).collect(),
            turn: FftPlanner::new().plan_fft_inverse(WINDOW),
            open: vec![0.0; WINDOW * 2],
            skip: BEFORE,
        }
    }

    /// Suma un instante y agrega a `out` lo que ya quedó terminado, con los dos lados entrelazados.
    pub fn say(&mut self, instant: &mut [Point], out: &mut Vec<f32>) {
        self.turn.process(instant);
        for ((frame, point), window) in self.open.chunks_exact_mut(2).zip(instant).zip(&self.window)
        {
            frame[0] += point.re * window;
            frame[1] += point.im * window;
        }
        if self.skip > 0 {
            self.skip -= 1;
        } else {
            out.extend_from_slice(&self.open[..HOP * 2]);
        }
        self.open.copy_within(HOP * 2.., 0);
        self.open[(WINDOW - HOP) * 2..].fill(0.0);
    }

    /// Lo último que queda.
    pub fn finish(self, out: &mut Vec<f32>) {
        out.extend_from_slice(&self.open[self.skip * HOP * 2..(WINDOW - HOP) * 2]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use wf_encode::FlacWriter;

    fn song(rate: u32, frames: usize) -> (Vec<f32>, Arc<dyn Source>) {
        let wave =
            |n: usize, step: f32| ((n as f32 * step).sin() + (n as f32 * step * 7.3).sin()) * 0.3;
        let samples: Vec<f32> =
            (0..frames).flat_map(|n| [wave(n, 0.021), wave(n, 0.034)]).collect();
        let mut writer = FlacWriter::new(Vec::new(), rate, 2, 16, frames as u64).unwrap();
        writer.write(&samples).unwrap();
        (samples, Arc::new(writer.finish().unwrap()))
    }

    /// Desarma y rearma, quedándose con `kept` de cada lado.
    fn through(source: Arc<dyn Source>, kept: [f32; 2]) -> Vec<f32> {
        let (mut ear, mut mouth) = (Ear::open(source).unwrap(), Mouth::new());
        let (mut out, mut points) = (Vec::new(), vec![Point::default(); WINDOW]);
        while let Some(instant) = ear.next().unwrap() {
            instant.with(|_| kept, &mut points);
            mouth.say(&mut points, &mut out);
        }
        mouth.finish(&mut out);
        out
    }

    #[test]
    fn what_is_taken_apart_comes_back_the_same_from_the_first_frame_to_the_last() {
        for frames in [1, 1023, 1024, 5000, 44_100 + 17] {
            let (samples, source) = song(RATE, frames);
            let out = through(source, [1.0, 1.0]);
            assert!(out.len() >= samples.len(), "{frames}");
            let off = out.iter().zip(&samples).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
            assert!(off < 3e-5, "{frames}: {off}");
            assert!(out[samples.len()..].iter().all(|rest| rest.abs() < 3e-5), "{frames}");
        }
    }

    #[test]
    fn each_side_goes_its_own_way() {
        let (samples, source) = song(RATE, 9000);
        let out = through(source, [0.0, 0.5]);
        for (out, frame) in out.chunks_exact(2).zip(samples.chunks_exact(2)) {
            assert!(out[0].abs() < 3e-5 && (out[1] - frame[1] / 2.0).abs() < 3e-5);
        }
    }

    #[test]
    fn another_rate_is_heard_at_the_one_the_net_knows() {
        let (_, source) = song(48_000, 48_000);
        let out = through(source, [1.0, 1.0]);
        assert!((out.len() / 2).abs_diff(44_100) <= WINDOW, "{}", out.len() / 2);
    }
}
