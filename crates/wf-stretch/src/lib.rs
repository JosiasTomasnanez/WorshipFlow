//! Cambia el tono y el tempo de una pista, sin correrla de su lugar.
//!
//! Se hace antes de tocar y el resultado queda guardado: son cuentas largas, y tocando no hay tiempo.
//! Según qué tenga grabado hay dos formas:
//!
//! - **Notas.** Pasa por Signalsmith Stretch, que la rehace con otra altura y otra duración. Suena
//!   natural, pero ablanda los golpes.
//! - **Ritmo.** Los golpes se copian tal cual, cada uno en su lugar, y el tiempo que falta o sobra se
//!   acomoda entre uno y otro. No cambia de tono: un bombo es el mismo en cualquiera.
//!
//! En las dos el cuadro N de la grabación termina en `N / speed`, a lo largo de toda la canción.

mod input;
mod notes;
mod output;
pub mod resample;
mod rhythm;

use std::io;
use std::sync::Arc;

use wf_decode::{DecodeError, Source, StemReader};
use wf_encode::Sink;

use crate::input::Input;
use crate::output::Output;
pub use crate::rhythm::Cut;
use crate::rhythm::Groove;

/// Más lenta o más rápida que esto ya no es la misma canción, y entre golpe y golpe no hay de dónde
/// sacar tanto.
const SLOWEST: f64 = 0.6;
const FASTEST: f64 = 1.6;

/// De qué manera se la quiere, comparada con la grabación.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Manner {
    /// Cuántos semitonos más arriba. Negativo es más abajo.
    pub semitones: f32,
    /// Qué tan rápido: 1 es como se grabó.
    pub speed: f64,
}

/// Qué tiene grabado una pista.
#[derive(Debug, Clone, Copy)]
pub enum Has<'a> {
    Notes,
    /// Conservan el timbre de quien canta. Si no, dos tonos más arriba parecen dibujos animados.
    Voices,
    /// Con los cortes que dio [`listen`].
    Rhythm(&'a [Cut]),
}

#[derive(Debug, thiserror::Error)]
pub enum Refused {
    #[error(transparent)]
    Read(#[from] DecodeError),
    #[error("no se pudo guardar: {0}")]
    Write(io::Error),
}

/// Cuánto dura después, en cuadros.
pub fn lasting(frames: u64, speed: f64) -> u64 {
    (frames as f64 / within(speed)).round() as u64
}

fn within(speed: f64) -> f64 {
    speed.clamp(SLOWEST, FASTEST)
}

/// Rehace una pista guardada y la deja en `sink`, con la misma frecuencia y los mismos canales.
/// `progress` se entera de cuánto va, de 0 a 1.
pub fn change(
    source: Arc<dyn Source>,
    sink: &mut dyn Sink,
    manner: Manner,
    has: Has<'_>,
    progress: &mut dyn FnMut(f32),
) -> Result<(), Refused> {
    let mut input = Input::open(source)?;
    let speed = within(manner.speed);
    let frames = lasting(input.frames, speed);
    // Un golpe copiado tal cual entra siempre.
    let room = if matches!(has, Has::Rhythm(_)) { 1 } else { 2 };
    let mut output = Output::new(sink, input.rate, input.lanes.len(), frames, room, progress)?;
    match has {
        Has::Rhythm(cuts) => rhythm::splice(&mut input, cuts, frames, &mut output)?,
        Has::Notes | Has::Voices => {
            let manner = Manner { speed, ..manner };
            let voices = matches!(has, Has::Voices);
            notes::stretch(&mut input, manner, voices, frames, &mut output)?;
        }
    }
    output.finish()
}

/// Dónde cortar una pista de ritmo para que vaya a otra velocidad. Si la batería viene en varias, van
/// juntas: cortadas en los mismos lugares, siguen sonando como una sola. Una que no se puede leer no
/// impide las demás.
pub fn listen(
    sources: Vec<Arc<dyn Source>>,
    speed: f64,
    progress: &mut dyn FnMut(f32),
) -> Vec<Cut> {
    let stems: Vec<StemReader> =
        sources.into_iter().filter_map(|source| StemReader::open(source).ok()).collect();
    let mut groove = Groove::default();
    let count = stems.len() as f32;
    for (n, stem) in stems.into_iter().enumerate() {
        groove.hear(stem, &mut |part| progress((n as f32 + part) / count));
    }
    groove.cuts(within(speed))
}
