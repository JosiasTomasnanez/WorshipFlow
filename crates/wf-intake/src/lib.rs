//! Recibe las pistas de una canción nueva, como vengan, y las deja listas para tocar.
//!
//! Cada una se lee entera una vez: es la única forma de enterarse hoy, y no el domingo, de que está
//! dañada. De ahí sale en FLAC, con su índice para saltar, a la misma frecuencia que las demás y con
//! un solo canal si los dos son iguales. De paso se la escucha, para dibujarla y para reconocer el
//! tempo y el tono.

pub mod listen;
pub mod names;

use std::io;
use std::sync::Arc;

use wf_decode::{DecodeError, Source, StemReader};
use wf_encode::{FlacWriter, Sink};
use wf_stretch::resample::{Resampler, FINE, ROUGH};

/// Puntos por segundo del dibujo de una pista.
pub const OUTLINE_PER_SECOND: u32 = 20;
/// Cuántas veces menos cuadros alcanzan para reconocer el tempo y el tono de lo que toca la banda.
pub const FOR_MUSIC: u32 = 4;
/// Y para el click y la voz guía, que tienen golpes y consonantes.
pub const FOR_GUIDES: u32 = 3;

/// Con 16 bits el ruido queda 96 dB abajo. Los otros 8 de un archivo de estudio ocupan el doble.
const BITS: u32 = 16;
/// Dos canales que se apartan menos que esto son el mismo.
const SAME: f32 = 2.5 / 32_768.0;
/// Si un archivo no dice cuánto dura, el índice se reserva para este largo, en segundos.
const LONG: u64 = 20 * 60;

#[derive(Debug, thiserror::Error)]
pub enum Refused {
    #[error(transparent)]
    Read(#[from] DecodeError),
    #[error("no se pudo guardar: {0}")]
    Write(io::Error),
}

/// Una pista ya guardada, y lo que se aprendió al leerla.
#[derive(Debug, Clone, Default)]
pub struct Kept {
    pub frames: u64,
    pub mono: bool,
    /// Hubo pedazos que no se pudieron leer, o el archivo termina antes de lo que dice. Ahí quedó
    /// silencio, y todo lo demás está en su lugar.
    pub damaged: bool,
    /// Lo más fuerte que llega a sonar. En 0 no hay nada grabado.
    pub peak: f32,
    /// Qué tan fuerte suena cada pedacito.
    pub outline: Vec<f32>,
    /// La pista en un canal y con menos cuadros, para escucharla después.
    pub small: Vec<f32>,
}

/// Lee una pista entera y la guarda en `sink`, a la frecuencia `rate`. La versión chica tiene `smaller`
/// veces menos cuadros. `progress` se entera de cuánto va, de 0 a 1.
pub fn keep(
    source: Arc<dyn Source>,
    sink: &mut dyn Sink,
    rate: u32,
    smaller: u32,
    progress: &mut dyn FnMut(f32),
) -> Result<Kept, Refused> {
    let mut reader = StemReader::open(source)?;
    // Casi todas las pistas de un solo micrófono vienen con dos canales iguales, y se nota recién al
    // leerlas. Se empieza como si fueran una, y si no lo son se empieza de nuevo.
    if let Some(kept) = attempt(&mut reader, sink, rate, true, smaller, progress)? {
        return Ok(kept);
    }
    let mut reader = reader.reopen()?;
    let kept = attempt(&mut reader, sink, rate, false, smaller, progress)?;
    Ok(kept.unwrap_or_default())
}

/// `None` si se la quiso guardar en un canal y tenía dos.
fn attempt(
    reader: &mut StemReader,
    sink: &mut dyn Sink,
    rate: u32,
    mono: bool,
    smaller: u32,
    progress: &mut dyn FnMut(f32),
) -> Result<Option<Kept>, Refused> {
    let info = reader.info();
    let own_rate = u64::from(info.sample_rate);
    let long = info.frames.unwrap_or(LONG * own_rate).max(1);
    let expected = long * u64::from(rate) / own_rate + 1;
    let mut writer = FlacWriter::new(sink, rate, if mono { 1 } else { 2 }, BITS, expected)
        .map_err(Refused::Write)?;
    let mut change =
        (info.sample_rate != rate).then(|| Resampler::new(info.sample_rate, rate, 2, FINE));
    let mut ears = Ears::new(rate, smaller);

    let mut chunk = vec![0.0; info.sample_rate as usize * 2];
    let mut ready = Vec::new();
    let mut read = 0;
    loop {
        let got = reader.read(&mut chunk)?;
        ready.clear();
        match &mut change {
            Some(change) if got > 0 => change.push(&chunk[..got * 2], &mut ready),
            Some(change) => change.finish(&mut ready),
            None => ready.extend_from_slice(&chunk[..got * 2]),
        }
        let differs = |frame: &[f32]| (frame[0] - frame[1]).abs() > SAME;
        if mono && ready.chunks_exact(2).any(differs) {
            return Ok(None);
        }
        ears.hear(&ready);
        if mono {
            let left: Vec<f32> = ready.iter().step_by(2).copied().collect();
            writer.write(&left).map_err(Refused::Write)?;
        } else {
            writer.write(&ready).map_err(Refused::Write)?;
        }
        if got == 0 {
            break;
        }
        read += got as u64;
        progress((read as f32 / long as f32).min(1.0));
    }
    if read == 0 {
        return Err(DecodeError::Damaged("no tiene audio".into()).into());
    }
    writer.finish().map_err(Refused::Write)?;
    // Una descarga cortada dice durar lo mismo que la original.
    let cut = reader.is_cut() || info.frames.is_some_and(|total| read + own_rate / 10 < total);
    Ok(Some(Kept { mono, damaged: reader.damaged() || cut, ..ears.learned() }))
}

/// La versión chica de una pista ya guardada.
pub fn small(source: Arc<dyn Source>, smaller: u32) -> Result<Vec<f32>, DecodeError> {
    let mut reader = StemReader::open(source)?;
    let mut ears = Ears::new(reader.info().sample_rate, smaller);
    let mut chunk = vec![0.0; reader.info().sample_rate as usize * 2];
    loop {
        match reader.read(&mut chunk)? {
            0 => return Ok(ears.learned().small),
            got => ears.hear(&chunk[..got * 2]),
        }
    }
}

/// Un pedacito de una pista, en un canal: lo que dura una frase de la voz guía.
pub fn piece(source: Arc<dyn Source>, from: u64, frames: usize) -> Result<Vec<f32>, DecodeError> {
    let mut reader = StemReader::open(source)?;
    reader.seek(from)?;
    let mut both = vec![0.0; frames * 2];
    let got = reader.read(&mut both)?;
    Ok(both[..got * 2].chunks_exact(2).map(|frame| (frame[0] + frame[1]) / 2.0).collect())
}

/// El dibujo de una pista, que se va haciendo mientras se la guarda.
pub struct Outline {
    window: usize,
    /// Suma de los cuadrados y cuadros del pedacito que se está midiendo.
    power: f64,
    filled: usize,
    points: Vec<f32>,
    peak: f32,
}

impl Outline {
    pub fn new(rate: u32) -> Self {
        let window = (rate / OUTLINE_PER_SECOND) as usize;
        Self { window, power: 0.0, filled: 0, points: Vec::new(), peak: 0.0 }
    }

    /// Lo que sigue, con los dos canales entrelazados.
    pub fn hear(&mut self, samples: &[f32]) {
        for frame in samples.chunks_exact(2) {
            let (left, right) = (frame[0], frame[1]);
            self.peak = self.peak.max(left.abs()).max(right.abs());
            // Por separado: dos canales al revés se anularían, pero suenan.
            self.power += f64::from(left * left + right * right) / 2.0;
            self.filled += 1;
            if self.filled == self.window {
                self.point();
            }
        }
    }

    fn point(&mut self) {
        self.points.push((self.power / self.filled as f64).sqrt() as f32);
        (self.power, self.filled) = (0.0, 0);
    }

    /// Qué tan fuerte suena cada pedacito, y lo más fuerte que llega a sonar.
    pub fn finish(mut self) -> (Vec<f32>, f32) {
        if self.filled > 0 {
            self.point();
        }
        (self.points, self.peak)
    }
}

/// Escucha mientras se guarda, sin quedarse con la canción entera en la memoria.
struct Ears {
    frames: u64,
    outline: Outline,
    shrink: Resampler,
    mono: Vec<f32>,
    small: Vec<f32>,
}

impl Ears {
    fn new(rate: u32, smaller: u32) -> Self {
        Self {
            frames: 0,
            outline: Outline::new(rate),
            shrink: Resampler::new(rate, rate / smaller.max(1), 1, ROUGH),
            mono: Vec::new(),
            small: Vec::new(),
        }
    }

    fn hear(&mut self, samples: &[f32]) {
        self.frames += (samples.len() / 2) as u64;
        self.outline.hear(samples);
        self.mono.clear();
        self.mono.extend(samples.chunks_exact(2).map(|frame| (frame[0] + frame[1]) / 2.0));
        self.shrink.push(&self.mono, &mut self.small);
    }

    fn learned(mut self) -> Kept {
        self.shrink.finish(&mut self.small);
        let (outline, peak) = self.outline.finish();
        Kept { frames: self.frames, peak, outline, small: self.small, ..Kept::default() }
    }
}
