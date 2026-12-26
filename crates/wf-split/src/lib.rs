//! Separa una canción entera en voz, batería, bajo y lo demás.
//!
//! De cada parte se encarga una red distinta ([`Net`]), que escucha la canción entera y anota cuánto de cada altura
//! es suyo en cada instante ([`hear`]). Son independientes, así que las cuatro pueden trabajar a la vez. Con las cuatro
//! notas se reparte el sonido ([`share`]). Nada se pierde ni se inventa: las cuatro pistas juntas suenan como la
//! grabación, y cada una está en su lugar exacto.

mod map;
mod net;
mod pack;
mod spectrum;

use std::sync::Arc;

use rustfft::num_complex::ComplexFloat;
use wf_decode::{DecodeError, Source};
use wf_encode::{FlacWriter, Sink};
use wf_intake::Outline;
pub use wf_intake::Refused;
use wf_stretch::resample::{Resampler, FINE};

use crate::map::Map;
pub use crate::net::Net;
use crate::net::SIDES;
pub use crate::pack::Damaged;
use crate::spectrum::{Ear, Mouth, Point, HEIGHTS, RATE, WINDOW};

/// Voz, batería, bajo y lo demás.
pub const PARTS: usize = 4;

/// Cuántos instantes mira la red de una vez: doce segundos.
const LONG: usize = 512;
/// Cuántos mira dos veces. Ahí pasa de a poco de una mirada a la otra, para que no se oiga el cambio.
const SHARED: usize = 64;
/// Cuántos quedan anotados con cada mirada.
const FRESH: usize = LONG - SHARED;
/// Lo que anota de cada instante.
const NOTE: usize = HEIGHTS * SIDES;
/// Más arriba de lo que conoce la red se hace como en estas, que son las últimas.
const TOP: usize = 128;

const BITS: u32 = 16;
/// Al sacarle algo a un sonido, lo que queda puede tener picos más altos que el entero.
const ROOM: u8 = 2;

/// Escucha la canción entera y anota en `notes` cuánto es de lo que conoce `net`. Ocupa unos 5 MB por minuto.
/// `progress` se entera de cuánto va, de 0 a 1. Lleva minutos: si se cortó, `noted` dice cuántos bytes ya hay en
/// `notes`, y sigue desde ahí.
pub fn hear(
    source: Arc<dyn Source>,
    net: &Net,
    notes: &mut dyn Sink,
    noted: u64,
    progress: &mut dyn FnMut(f32),
) -> Result<(), Refused> {
    let mut ear = Ear::open(source)?;
    let mut input = Map::new(LONG, HEIGHTS, SIDES);
    let mut before: Vec<f32> = Vec::new();
    let mut filled = 0;
    let mut ended = false;
    // La última mirada se hace de nuevo, sin anotarla: la que sigue empieza donde ella terminó.
    let passed = (noted / NOTE as u64) as usize / FRESH;
    let mut again = passed > 0;
    let mut written = 0;
    for _ in 0..passed.saturating_sub(1) * FRESH {
        ear.next()?.ok_or(DecodeError::Damaged("las notas son de otra canción".into()))?;
        written += NOTE as u64;
    }
    while !ended {
        while filled < LONG && !ended {
            let Some(instant) = ear.next()? else {
                ended = true;
                break;
            };
            for (height, cells) in input.row_mut(filled).chunks_exact_mut(SIDES).enumerate() {
                cells.copy_from_slice(&instant.sides(height).map(ComplexFloat::abs));
            }
            filled += 1;
        }
        for row in filled..LONG {
            input.row_mut(row).fill(0.0);
        }
        let mut bytes = Vec::with_capacity(filled * NOTE);
        if ended && filled == SHARED && !before.is_empty() {
            // Terminó justo: no hay nada nuevo que mirar.
            bytes.extend(before.iter().map(|part| shorten(*part)));
        } else {
            let seen = net.look(&input);
            let ready = if ended { filled } else { FRESH };
            let from = if again { FRESH } else { 0 };
            written += (from * NOTE) as u64;
            for row in from..ready {
                let fresh = (row + 1) as f32 / (SHARED + 1) as f32;
                let old = before.get(row * NOTE..(row + 1) * NOTE);
                bytes.extend(seen.row(row).iter().enumerate().map(|(n, new)| {
                    shorten(old.map_or(*new, |old| old[n] + (new - old[n]) * fresh))
                }));
            }
            before.clear();
            for row in FRESH..LONG {
                before.extend_from_slice(seen.row(row));
            }
        }
        again = false;
        notes.write_at(written, &bytes).map_err(Refused::Write)?;
        written += bytes.len() as u64;
        for row in 0..SHARED {
            let last = input.row(FRESH + row).to_vec();
            input.row_mut(row).copy_from_slice(&last);
        }
        filled = SHARED;
        progress(ear.done());
    }
    Ok(())
}

/// Una nota entra en un byte. Las más chicas, que son casi todas, van con más detalle.
fn shorten(part: f32) -> u8 {
    (part.max(0.0).sqrt() * 255.0).round() as u8
}

/// Una de las pistas que salieron.
#[derive(Debug, Clone, Default)]
pub struct Part {
    pub outline: Vec<f32>,
    pub peak: f32,
}

/// Cómo quedó.
#[derive(Debug, Clone, Default)]
pub struct Shared {
    pub frames: u64,
    /// Hubo pedazos de la canción que no se pudieron leer.
    pub damaged: bool,
    pub parts: Vec<Part>,
}

/// Reparte la canción según lo que anotó [`hear`] de cada parte. `notes` y `sinks` van en el mismo orden.
pub fn share<S: Sink>(
    source: Arc<dyn Source>,
    notes: &[Arc<dyn Source>],
    sinks: Vec<S>,
    progress: &mut dyn FnMut(f32),
) -> Result<Shared, Refused> {
    let mut ear = Ear::open(source)?;
    let info = ear.info();
    let mut makers = Vec::new();
    for sink in sinks {
        makers.push(Maker::new(sink, info.sample_rate, info.channels == 1, info.frames)?);
    }
    let mut parts = vec![[0.0_f32; NOTE]; notes.len()];
    let mut bytes = [0; NOTE];
    let mut at = 0;
    while let Some(instant) = ear.next()? {
        for (note, part) in notes.iter().zip(&mut parts) {
            whole(note.as_ref(), at, &mut bytes)?;
            // Pesa su fuerza al cuadrado, y la nota ya viene en raíz.
            for (cell, byte) in part.iter_mut().zip(bytes) {
                *cell = (f32::from(byte) / 255.0).powi(4);
            }
        }
        at += NOTE as u64;
        even(&mut parts);
        for (maker, part) in makers.iter_mut().zip(&parts) {
            maker.say(instant, part)?;
        }
        progress(ear.done());
    }
    let mut shared = Shared { damaged: ear.damaged(), ..Shared::default() };
    for maker in makers {
        let (frames, part) = maker.finish()?;
        shared.frames = frames;
        shared.parts.push(part);
    }
    Ok(shared)
}

/// Hace que entre todas sumen uno. Lo que no es de nadie va por partes iguales.
fn even(parts: &mut [[f32; NOTE]]) {
    let equal = 1.0 / parts.len() as f32;
    for cell in 0..NOTE {
        let total: f32 = parts.iter().map(|part| part[cell]).sum();
        for part in parts.iter_mut() {
            part[cell] = if total > 0.0 { part[cell] / total } else { equal };
        }
    }
}

fn whole(note: &dyn Source, at: u64, bytes: &mut [u8]) -> Result<(), DecodeError> {
    let mut read = 0;
    while read < bytes.len() {
        match note.read_at(at + read as u64, &mut bytes[read..])? {
            0 => return Err(DecodeError::Damaged("faltan notas".into())),
            got => read += got,
        }
    }
    Ok(())
}

/// Arma y guarda una pista.
struct Maker<S: Sink> {
    writer: FlacWriter<S>,
    outline: Outline,
    mouth: Mouth,
    change: Option<Resampler>,
    mono: bool,
    instant: Vec<Point>,
    said: Vec<f32>,
    ready: Vec<f32>,
    frames: u64,
    /// Cuánto dura la canción, si se sabe: la pista dura lo mismo.
    wanted: Option<u64>,
}

/// Si la canción no dice cuánto dura, el índice se reserva para este largo, en segundos.
const UNKNOWN: u64 = 20 * 60;

impl<S: Sink> Maker<S> {
    fn new(sink: S, rate: u32, mono: bool, frames: Option<u64>) -> Result<Self, Refused> {
        let expected = frames.unwrap_or(UNKNOWN * u64::from(rate));
        let writer = FlacWriter::new(sink, rate, if mono { 1 } else { 2 }, BITS, expected);
        Ok(Self {
            writer: writer.map_err(Refused::Write)?.with_room(ROOM),
            outline: Outline::new(rate),
            mouth: Mouth::new(),
            change: (rate != RATE).then(|| Resampler::new(RATE, rate, 2, FINE)),
            mono,
            instant: vec![Point::default(); WINDOW],
            said: Vec::new(),
            ready: Vec::new(),
            frames: 0,
            wanted: frames,
        })
    }

    fn say(&mut self, instant: &spectrum::Instant, part: &[f32; NOTE]) -> Result<(), Refused> {
        let mut above = [0.0; SIDES];
        for cells in part.chunks_exact(SIDES).skip(HEIGHTS - TOP) {
            above.iter_mut().zip(cells).for_each(|(sum, cell)| *sum += cell / TOP as f32);
        }
        let kept = |height: usize| match part.get(height * SIDES..(height + 1) * SIDES) {
            Some(cells) => [cells[0], cells[1]],
            None => above,
        };
        instant.with(kept, &mut self.instant);
        self.said.clear();
        self.mouth.say(&mut self.instant, &mut self.said);
        self.ready.clear();
        match &mut self.change {
            Some(change) => change.push(&self.said, &mut self.ready),
            None => self.ready.extend_from_slice(&self.said),
        }
        self.keep()
    }

    fn keep(&mut self) -> Result<(), Refused> {
        let left = self.wanted.map_or(u64::MAX, |wanted| wanted - self.frames);
        self.ready.truncate(usize::try_from(left.saturating_mul(2)).unwrap_or(usize::MAX));
        self.frames += (self.ready.len() / 2) as u64;
        self.outline.hear(&self.ready);
        if self.mono {
            let left: Vec<f32> = self.ready.iter().step_by(2).copied().collect();
            self.writer.write(&left).map_err(Refused::Write)
        } else {
            self.writer.write(&self.ready).map_err(Refused::Write)
        }
    }

    fn finish(mut self) -> Result<(u64, Part), Refused> {
        self.said.clear();
        std::mem::replace(&mut self.mouth, Mouth::new()).finish(&mut self.said);
        self.ready.clear();
        match &mut self.change {
            Some(change) => {
                change.push(&self.said, &mut self.ready);
                change.finish(&mut self.ready);
            }
            None => self.ready.append(&mut self.said),
        }
        if let Some(wanted) = self.wanted {
            self.ready.resize((wanted - self.frames) as usize * 2, 0.0);
        }
        self.keep()?;
        self.writer.finish().map_err(Refused::Write)?;
        let (outline, peak) = self.outline.finish();
        Ok((self.frames, Part { outline, peak }))
    }
}
