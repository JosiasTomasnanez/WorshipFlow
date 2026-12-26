//! Separa una canción entera en voz, batería, bajo y lo demás.
//!
//! Una red ([`Net`]) la escucha de a once segundos y anota cómo suenan la voz, la batería y el bajo ([`hear`]). Cada
//! mirada es independiente, así que varias pueden ir a la vez. Con todas las notas se arman las pistas ([`share`]). Lo
//! demás es lo que queda al sacar esas tres: nada se pierde ni se inventa, y las cuatro juntas son la grabación.

mod layers;
mod net;
mod pack;
mod spectrum;
mod table;

use std::sync::Arc;

use wf_decode::{DecodeError, Source, StemReader};
use wf_encode::{FlacWriter, Sink};
use wf_intake::Outline;
pub use wf_intake::Refused;
use wf_stretch::resample::{Resampler, FINE};

pub use crate::net::Net;
use crate::net::{KNOWN, LOOK, SIDES};
pub use crate::pack::Damaged;
use crate::spectrum::HOP;

/// Voz, batería, bajo y lo demás.
pub const PARTS: usize = KNOWN + 1;

/// A esta frecuencia aprendió la red.
const RATE: u32 = 44_100;
/// Cada cuánto empieza una mirada. Lo que sigue hasta el final se mira dos veces, y ahí pasa de a poco de una a la
/// otra: así no se oye el cambio.
const STEP: usize = 355 * HOP;
const SHARED: usize = LOOK - STEP;
/// Lo que ocupa cada cuadro anotado.
const NOTE: usize = KNOWN * SIDES * 2;
/// Al final de cada mirada va la fuerza de cada parte, y la de la canción.
const LOUD: usize = (KNOWN + 1) * 4;
/// Una parte con menos fuerza que esto, contra la de la canción, no está: son restos de las otras. Se queda en lo demás.
const EMPTY: f64 = 1.0 / 3000.0;

const BITS: u32 = 16;
/// Al sacarle algo a un sonido, lo que queda puede tener picos más altos que el entero.
const ROOM: u8 = 2;
/// Hasta dónde se puede contar un sonido con esos bits y ese lugar.
const FULL: f32 = 32_768.0 / ROOM as f32;

/// La canción, como la escucha la red.
struct Ear {
    reader: StemReader,
    /// Cuántos cuadros son, a la frecuencia de la red.
    long: u64,
}

impl Ear {
    fn open(source: Arc<dyn Source>) -> Result<Self, DecodeError> {
        let mut reader = StemReader::open(source)?;
        let info = reader.info();
        let frames = match info.frames {
            Some(frames) => frames,
            None => {
                let mut chunk = vec![0.0; info.sample_rate as usize * SIDES];
                while reader.read(&mut chunk)? > 0 {}
                reader.position()
            }
        };
        let long = (frames * u64::from(RATE)).div_ceil(u64::from(info.sample_rate));
        Ok(Self { reader, long })
    }

    fn looks(&self) -> usize {
        match self.long {
            0 => 0,
            long => long.saturating_sub(LOOK as u64).div_ceil(STEP as u64) as usize + 1,
        }
    }

    /// Desde qué cuadro sirve lo que ve una mirada, y cuántos.
    fn part(&self, which: usize) -> (u64, usize) {
        let from = (which * STEP) as u64;
        (from, self.long.saturating_sub(from).min(LOOK as u64) as usize)
    }

    /// Lo que suena desde un cuadro. Después del final hay silencio.
    fn listen(&mut self, from: u64) -> Result<Vec<f32>, DecodeError> {
        /// Al cambiar de frecuencia, los primeros cuadros miran a los de antes.
        const BEFORE: u64 = 4096;
        let rate = self.reader.info().sample_rate;
        let common = gcd(rate, RATE);
        // Tiene que empezar donde un cuadro de una coincide con uno de la otra.
        let blocks = if rate == RATE { from } else { from.saturating_sub(BEFORE) }
            / u64::from(RATE / common);
        self.reader.seek(blocks * u64::from(rate / common))?;
        let skip = (from - blocks * u64::from(RATE / common)) as usize * SIDES;
        let mut change = (rate != RATE).then(|| Resampler::new(rate, RATE, SIDES, FINE));
        let mut out = Vec::new();
        let mut chunk = vec![0.0; rate as usize * SIDES];
        while out.len() < skip + LOOK * SIDES {
            let got = self.reader.read(&mut chunk)?;
            match &mut change {
                Some(change) if got == 0 => change.finish(&mut out),
                Some(change) => change.push(&chunk[..got * SIDES], &mut out),
                None => out.extend_from_slice(&chunk[..got * SIDES]),
            }
            if got == 0 {
                break;
            }
        }
        out.drain(..skip.min(out.len()));
        out.resize(LOOK * SIDES, 0.0);
        Ok(out)
    }
}

fn gcd(a: u32, b: u32) -> u32 {
    if b == 0 {
        a
    } else {
        gcd(b, a % b)
    }
}

/// En cuántas miradas se escucha una canción, y cuántos bytes ocupan las notas de cada una. Si las de una ya están
/// enteras, no hace falta volver a hacerla.
pub fn looks(source: Arc<dyn Source>) -> Result<Vec<u64>, Refused> {
    let ear = Ear::open(source)?;
    Ok((0..ear.looks()).map(|which| (ear.part(which).1 * NOTE + LOUD) as u64).collect())
}

/// Hace una de las miradas de [`looks`], y la anota en `notes`. Lleva varios segundos: `progress` se entera de cuánto
/// va, de 0 a 1.
pub fn hear(
    source: Arc<dyn Source>,
    net: &Net,
    which: usize,
    notes: &mut dyn Sink,
    progress: &mut dyn FnMut(f32),
) -> Result<(), Refused> {
    let mut ear = Ear::open(source)?;
    let (from, count) = ear.part(which);
    // La última mira también lo de antes, en lugar de silencio: cuanto más oye, mejor entiende.
    let start = from.min(ear.long.saturating_sub(LOOK as u64));
    let song = ear.listen(start)?;
    let heard = net.look(&song, progress);
    let skip = (from - start) as usize;
    let heard = &heard[skip * KNOWN * SIDES..][..count * KNOWN * SIDES];
    let song = &song[skip * SIDES..][..count * SIDES];
    let mut loud = [0.0_f32; KNOWN + 1];
    for (cells, song) in heard.chunks_exact(KNOWN * SIDES).zip(song.chunks_exact(SIDES)) {
        for (loud, sides) in loud.iter_mut().zip(cells.chunks_exact(SIDES).chain([song])) {
            *loud += sides.iter().map(|side| side * side).sum::<f32>();
        }
    }
    let bytes = heard.iter().flat_map(|cell| short(*cell).to_le_bytes());
    let bytes: Vec<u8> = bytes.chain(loud.into_iter().flat_map(f32::to_le_bytes)).collect();
    notes.write_at(0, &bytes).map_err(Refused::Write)
}

/// Como lo guarda el archivo de la pista.
fn short(cell: f32) -> i16 {
    (cell * FULL).round() as i16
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

/// Arma las cuatro pistas con lo que anotó [`hear`] en cada mirada. Van en este orden: voz, batería, bajo y lo demás.
pub fn share<S: Sink>(
    source: Arc<dyn Source>,
    notes: &[Arc<dyn Source>],
    sinks: [S; PARTS],
    progress: &mut dyn FnMut(f32),
) -> Result<Shared, Refused> {
    let mut known = Known::open(Ear::open(source.clone())?, notes)?;
    let mut reader = StemReader::open(source)?;
    let info = reader.info();
    let expected = info.frames.unwrap_or(known.ear.long * u64::from(info.sample_rate) / 44_100);
    let mono = info.channels == 1;
    let mut makers = Vec::new();
    for sink in sinks {
        makers.push(Maker::new(sink, info.sample_rate, mono, expected)?);
    }
    let mut chunk = vec![0.0; info.sample_rate as usize * SIDES];
    let mut rest = chunk.clone();
    let mut part = chunk.clone();
    let mut cells = Vec::new();
    loop {
        let count = reader.read(&mut chunk)?;
        if count == 0 {
            break;
        }
        known.next(count, &mut cells)?;
        let (rest, part) = (&mut rest[..count * SIDES], &mut part[..count * SIDES]);
        rest.copy_from_slice(&chunk[..count * SIDES]);
        for (n, maker) in makers[..KNOWN].iter_mut().enumerate() {
            if known.empty[n] {
                part.fill(0.0);
                maker.keep(part)?;
                continue;
            }
            let sides = cells.chunks_exact(KNOWN * SIDES).map(|cells| &cells[n * SIDES..]);
            for (part, sides) in part.chunks_exact_mut(SIDES).zip(sides) {
                let sides =
                    if mono { [(sides[0] + sides[1]) / 2.0; 2] } else { [sides[0], sides[1]] };
                // Lo que se saca es lo que va a quedar guardado: así, al juntarlas, no falta ni sobra nada.
                part.copy_from_slice(&sides.map(|side| f32::from(short(side)) / FULL));
            }
            rest.iter_mut().zip(&*part).for_each(|(rest, part)| *rest -= part);
            maker.keep(part)?;
        }
        makers[KNOWN].keep(rest)?;
        progress((reader.position() as f32 / expected.max(1) as f32).min(1.0));
    }
    let mut shared = Shared { damaged: reader.damaged(), frames: reader.position(), parts: vec![] };
    for maker in makers {
        shared.parts.push(maker.finish()?);
    }
    Ok(shared)
}

/// Va leyendo lo que se anotó, a la frecuencia de la canción.
struct Known<'a> {
    ear: Ear,
    notes: &'a [Arc<dyn Source>],
    which: usize,
    /// El final de la mirada anterior, que también lo vio la que sigue.
    before: Vec<f32>,
    change: Option<Resampler>,
    ready: Vec<f32>,
    /// Lo que no hay en esta canción.
    empty: [bool; KNOWN],
}

impl<'a> Known<'a> {
    fn open(ear: Ear, notes: &'a [Arc<dyn Source>]) -> Result<Self, DecodeError> {
        if notes.len() != ear.looks() {
            return Err(DecodeError::Damaged("faltan notas".into()));
        }
        let rate = ear.reader.info().sample_rate;
        let change = (rate != RATE).then(|| Resampler::new(RATE, rate, KNOWN * SIDES, FINE));
        let mut loud = [0.0_f64; KNOWN + 1];
        for (which, notes) in notes.iter().enumerate() {
            let mut bytes = [0; LOUD];
            whole(notes.as_ref(), (ear.part(which).1 * NOTE) as u64, &mut bytes)?;
            for (loud, four) in loud.iter_mut().zip(bytes.chunks_exact(4)) {
                *loud += f64::from(f32::from_le_bytes([four[0], four[1], four[2], four[3]]));
            }
        }
        let empty = std::array::from_fn(|n| loud[n] <= loud[KNOWN] * EMPTY);
        Ok(Self { ear, notes, which: 0, before: Vec::new(), change, ready: Vec::new(), empty })
    }

    /// Deja en `out` los `count` cuadros que siguen.
    fn next(&mut self, count: usize, out: &mut Vec<f32>) -> Result<(), DecodeError> {
        let count = count * KNOWN * SIDES;
        while self.ready.len() < count && self.which < self.notes.len() {
            self.read()?;
        }
        out.clear();
        out.extend(self.ready.drain(..count.min(self.ready.len())));
        out.resize(count, 0.0);
        Ok(())
    }

    fn read(&mut self) -> Result<(), DecodeError> {
        let (_, count) = self.ear.part(self.which);
        let mut bytes = vec![0; count * NOTE];
        whole(self.notes[self.which].as_ref(), 0, &mut bytes)?;
        let mut cells: Vec<f32> = bytes
            .chunks_exact(2)
            .map(|two| f32::from(i16::from_le_bytes([two[0], two[1]])) / FULL)
            .collect();
        let frame = KNOWN * SIDES;
        for (n, (cells, before)) in
            cells.chunks_exact_mut(frame).zip(self.before.chunks_exact(frame)).enumerate()
        {
            let fresh = (n as f32 + 0.5) / SHARED as f32;
            for (cell, before) in cells.iter_mut().zip(before) {
                *cell = before + (*cell - before) * fresh;
            }
        }
        self.which += 1;
        let last = self.which == self.notes.len();
        self.before = if last { Vec::new() } else { cells.split_off(STEP * frame) };
        match &mut self.change {
            Some(change) => {
                change.push(&cells, &mut self.ready);
                if last {
                    change.finish(&mut self.ready);
                }
            }
            None => self.ready.append(&mut cells),
        }
        Ok(())
    }
}

fn whole(note: &dyn Source, from: u64, bytes: &mut [u8]) -> Result<(), DecodeError> {
    let mut read = 0;
    while read < bytes.len() {
        match note.read_at(from + read as u64, &mut bytes[read..])? {
            0 => return Err(DecodeError::Damaged("faltan notas".into())),
            got => read += got,
        }
    }
    Ok(())
}

/// Guarda una pista.
struct Maker<S: Sink> {
    writer: FlacWriter<S>,
    outline: Outline,
    mono: bool,
}

impl<S: Sink> Maker<S> {
    fn new(sink: S, rate: u32, mono: bool, frames: u64) -> Result<Self, Refused> {
        let writer = FlacWriter::new(sink, rate, if mono { 1 } else { 2 }, BITS, frames);
        let writer = writer.map_err(Refused::Write)?.with_room(ROOM);
        Ok(Self { writer, outline: Outline::new(rate), mono })
    }

    fn keep(&mut self, sound: &[f32]) -> Result<(), Refused> {
        self.outline.hear(sound);
        if self.mono {
            let left: Vec<f32> = sound.iter().step_by(SIDES).copied().collect();
            self.writer.write(&left).map_err(Refused::Write)
        } else {
            self.writer.write(sound).map_err(Refused::Write)
        }
    }

    fn finish(self) -> Result<Part, Refused> {
        self.writer.finish().map_err(Refused::Write)?;
        let (outline, peak) = self.outline.finish();
        Ok(Part { outline, peak })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(rate: u32, frames: usize) -> Arc<dyn Source> {
        let samples: Vec<f32> =
            (0..frames).flat_map(|n| wave(n as f64 / f64::from(rate))).collect();
        let mut writer = FlacWriter::new(Vec::new(), rate, 2, 16, frames as u64).unwrap();
        writer.write(&samples).unwrap();
        Arc::new(writer.finish().unwrap())
    }

    /// Un sonido que nunca se repite: si algo se corre un cuadro, se nota.
    fn wave(second: f64) -> [f32; 2] {
        let slow = 0.6 + 0.3 * (second * 1.7).sin();
        [900.0, 1270.0]
            .map(|height| (slow * (second * height + second * second * 40.0).sin()) as f32)
    }

    #[test]
    fn listens_from_the_exact_frame_whatever_the_rate() {
        for rate in [44_100, 48_000, 32_000] {
            let seconds = 30;
            let mut ear = Ear::open(tone(rate, rate as usize * seconds)).unwrap();
            assert_eq!(ear.long, 44_100 * seconds as u64);
            // También para atrás.
            for from in [STEP, 0, STEP * 2, 777, 44_100 * seconds - LOOK] {
                let heard = ear.listen(from as u64).unwrap();
                assert_eq!(heard.len(), LOOK * SIDES);
                for (n, frame) in heard.chunks_exact(SIDES).enumerate() {
                    let at = from + n;
                    // Al principio y al final, cambiar de frecuencia deja un borde.
                    let edge = rate != RATE && (at < 200 || at + 200 > 44_100 * seconds);
                    let wanted =
                        if at < 44_100 * seconds { wave(at as f64 / 44_100.0) } else { [0.0; 2] };
                    let off = (frame[0] - wanted[0]).abs().max((frame[1] - wanted[1]).abs());
                    assert!(edge || off < 2e-3, "{rate} {from} {n}: {off}");
                }
            }
        }
    }

    #[test]
    fn looks_reach_the_end_and_no_further() {
        let bytes = |frames: usize| looks(tone(RATE, frames)).unwrap();
        assert_eq!(bytes(1), [(NOTE + LOUD) as u64]);
        assert_eq!(bytes(LOOK), [(LOOK * NOTE + LOUD) as u64]);
        let two = [LOOK * NOTE, (SHARED + 1) * NOTE].map(|bytes| (bytes + LOUD) as u64);
        assert_eq!(bytes(LOOK + 1), two);
        assert_eq!(bytes(STEP + LOOK).len(), 2);
        assert_eq!(bytes(STEP + LOOK + 1).len(), 3);
    }
}
