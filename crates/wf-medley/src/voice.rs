use std::f32::consts::FRAC_PI_2;

use wf_decode::{DecodeError, StemReader};
use wf_stretch::resample::{Resampler, FINE};

use crate::Piece;

/// Cuadros que se leen por vez.
const CHUNK: usize = 8192;

/// Un pedazo mientras suena. Lee el archivo por su lado: en un cruce, dos pueden estar en el mismo.
pub(crate) struct Voice {
    reader: StemReader,
    piece: Piece,
    short: u64,
    change: Option<Resampler>,
    /// Cuadro de la grabación que sigue. Antes del principio y después del final hay silencio.
    next: i64,
    /// Lo que ya está listo, desde el cuadro `first` de la pista nueva.
    ready: Vec<f32>,
    first: i64,
    chunk: Vec<f32>,
}

impl Voice {
    pub fn new(
        stem: &StemReader,
        piece: Piece,
        rate: u32,
        short: u64,
    ) -> Result<Self, DecodeError> {
        let own = stem.info().sample_rate;
        let common = gcd(own, rate).max(1);
        let (up, down) = (i64::from(rate / common), i64::from(own / common));
        // Se empieza a leer antes, en un lugar donde los cuadros de las dos frecuencias coinciden.
        let margin = short as i64 + if own == rate { 0 } else { 4 * FINE as i64 };
        let steps = (margin as u64).div_ceil(up as u64) as i64;
        Ok(Self {
            reader: stem.reopen()?,
            piece,
            short,
            change: (own != rate).then(|| Resampler::new(own, rate, 2, FINE)),
            next: piece.from - steps * down,
            ready: Vec::new(),
            first: piece.at as i64 - steps * up,
            chunk: vec![0.0; CHUNK * 2],
        })
    }

    pub fn until(&self) -> u64 {
        self.piece.until
    }

    pub fn damaged(&self) -> bool {
        self.reader.damaged()
    }

    /// Suma lo suyo a `out`, que empieza en el cuadro `start` de la pista nueva.
    pub fn add(&mut self, start: u64, out: &mut [f32]) -> Result<(), DecodeError> {
        let begins = self.piece.at.saturating_sub(self.short).max(start);
        let ends = self.piece.until.min(start + out.len() as u64 / 2);
        if begins >= ends {
            return Ok(());
        }
        let mut result = Ok(());
        while self.first + (self.ready.len() as i64 / 2) < ends as i64 {
            result = result.and(self.read());
        }
        let skip = (begins as i64 - self.first) as usize;
        let mine = &self.ready[skip * 2..];
        let theirs = &mut out[(begins - start) as usize * 2..(ends - start) as usize * 2];
        for ((frame, own), at) in theirs.chunks_exact_mut(2).zip(mine.chunks_exact(2)).zip(begins..)
        {
            let gain = self.gain(at);
            frame[0] += own[0] * gain;
            frame[1] += own[1] * gain;
        }
        let used = (ends as i64 - self.first) as usize;
        self.ready.drain(..used * 2);
        self.first = ends as i64;
        result
    }

    fn gain(&self, at: u64) -> f32 {
        let Piece { at: whole, until, fades, gain, .. } = self.piece;
        let share = |frames: u64, of: u64| (frames as f32 - 0.5) / of as f32;
        // Entre las dos puntas de un cruce suman siempre lo mismo.
        let coming = if at < whole { share(self.short + at + 1 - whole, self.short) } else { 1.0 };
        let left = until - at;
        let going = if fades > self.short {
            // Se va rápido y termina suave, como un acorde que se deja sonar.
            if left < fades {
                share(left, fades).powi(3)
            } else {
                1.0
            }
        } else if left <= self.short {
            (share(left, self.short) * FRAC_PI_2).sin()
        } else {
            1.0
        };
        let coming = if coming < 1.0 { (coming * FRAC_PI_2).sin() } else { 1.0 };
        gain * coming * going
    }

    fn read(&mut self) -> Result<(), DecodeError> {
        let silent = self.next.saturating_neg().clamp(0, CHUNK as i64) as usize;
        self.chunk.fill(0.0);
        let result = if silent < CHUNK {
            let from = (self.next + silent as i64) as u64;
            let beyond = self.reader.info().frames.is_some_and(|frames| from >= frames);
            if beyond {
                Ok(0)
            } else {
                self.fetch(from, silent)
            }
        } else {
            Ok(0)
        };
        self.next += CHUNK as i64;
        match &mut self.change {
            Some(change) => change.push(&self.chunk, &mut self.ready),
            None => self.ready.extend_from_slice(&self.chunk),
        }
        result.map(|_| ())
    }

    fn fetch(&mut self, from: u64, silent: usize) -> Result<usize, DecodeError> {
        if self.reader.position() != from {
            self.reader.seek(from)?;
        }
        self.reader.read(&mut self.chunk[silent * 2..])
    }
}

fn gcd(one: u32, other: u32) -> u32 {
    if other == 0 {
        one
    } else {
        gcd(other, one % other)
    }
}
