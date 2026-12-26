//! Une partes de varias canciones en una sola pista.
//!
//! El resultado es un archivo como cualquiera: para todo lo demás, un medley es una canción más. Cada pedazo cae en el
//! cuadro exacto que se le pide, así las pistas quedan juntas aunque salgan de grabaciones distintas. Lo que no se
//! puede leer es silencio del mismo largo.

mod voice;

use std::io;
use std::sync::Arc;

use wf_decode::{Source, StemReader};
use wf_encode::{FlacWriter, Sink};

use crate::voice::Voice;

/// Una pista que se une nunca es más fuerte que esto: al encimarse dos pedazos podrían pasarse de lo que entra.
const ROOM: u8 = 2;
const BITS: u32 = 16;
/// Lo que duran los cruces, en partes de un segundo. Es lo mismo que al saltar tocando.
const SHORT: u32 = 100;

/// Un pedazo de una grabación, y dónde va.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Piece {
    pub source: usize,
    /// Cuadro de la pista nueva donde ya se oye entero. Un instante antes entra de a poco.
    pub at: u64,
    /// Cuadro de la grabación que va ahí.
    pub from: i64,
    /// Cuadro de la pista nueva donde ya no se oye.
    pub until: u64,
    /// Cuántos cuadros antes empieza a apagarse. Si no llega a lo que dura un cruce, es un cruce.
    pub fades: u64,
    /// Cuánto más fuerte o más suave que en la grabación: así dos canciones quedan parejas.
    pub gain: f32,
}

/// Cómo quedó.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Joined {
    /// Algo no se pudo leer, y ahí quedó silencio.
    pub damaged: bool,
}

/// Une los pedazos en una pista de `frames` cuadros a la frecuencia `rate`, y la guarda en `sink`. `heard` recibe todo
/// lo que se guarda, con los dos canales entrelazados, y cuánto va, de 0 a 1.
pub fn join(
    sources: Vec<Arc<dyn Source>>,
    pieces: &[Piece],
    rate: u32,
    frames: u64,
    sink: &mut dyn Sink,
    mut heard: impl FnMut(&[f32], f32),
) -> io::Result<Joined> {
    let stems: Vec<_> = sources.into_iter().map(|one| StemReader::open(one).ok()).collect();
    let used = || pieces.iter().map(|piece| stems.get(piece.source).and_then(Option::as_ref));
    let mut damaged = used().any(|stem| stem.is_none());
    let mono = used().flatten().all(|stem| stem.info().channels == 1);

    let short = u64::from(rate / SHORT).max(1);
    let mut waiting: Vec<Piece> =
        pieces.iter().copied().filter(|piece| piece.at < piece.until).collect();
    waiting.sort_by_key(|piece| std::cmp::Reverse(piece.at));
    let mut voices: Vec<Voice> = Vec::new();

    let lanes = if mono { 1 } else { 2 };
    let mut writer = FlacWriter::new(sink, rate, lanes, BITS, frames)?.with_room(ROOM);
    let mut mixed = vec![0.0; rate as usize * 2];
    let mut left = Vec::new();
    let mut done = 0;
    while done < frames {
        let count = (frames - done).min(u64::from(rate));
        let out = &mut mixed[..count as usize * 2];
        out.fill(0.0);
        while let Some(piece) = waiting.pop_if(|piece| piece.at < done + count + short) {
            let stem = stems.get(piece.source).and_then(Option::as_ref);
            match stem.map(|stem| Voice::new(stem, piece, rate, short)) {
                Some(Ok(voice)) => voices.push(voice),
                Some(Err(_)) => damaged = true,
                None => {}
            }
        }
        for voice in &mut voices {
            damaged |= voice.add(done, out).is_err() || voice.damaged();
        }
        done += count;
        voices.retain(|voice| voice.until() > done);
        heard(out, done as f32 / frames as f32);
        if mono {
            left.clear();
            left.extend(out.iter().step_by(2));
            writer.write(&left)?;
        } else {
            writer.write(out)?;
        }
    }
    writer.finish()?;
    Ok(Joined { damaged })
}
