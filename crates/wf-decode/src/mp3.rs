//! Índice de cuadros MP3.
//!
//! Un MP3 no dice en qué byte cae cada momento de la canción: para saltar al minuto cuatro hay
//! que recorrerlo desde el principio. Con 16 pistas eso puede tardar más que un compás. Acá se
//! recorre una sola vez, al abrir la canción, y se anota dónde empieza cada cuadro.

use std::io;
use std::sync::Arc;

use symphonia::core::codecs::audio::well_known::CODEC_ID_MP3;
use symphonia::core::codecs::audio::AudioCodecParameters;

use crate::source::Source;
use crate::Block;

const WINDOW: usize = 64 * 1024;
/// Hasta dónde buscar el primer cuadro si hay basura al principio.
const MAX_JUNK: u64 = 1024 * 1024;
/// Lugar de un cuadro ilegible: ocupa su tiempo, pero suena como silencio.
const LOST: u32 = u32::MAX;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Header {
    /// Bytes del cuadro completo, cabecera incluida.
    size: usize,
    sample_rate: u32,
    channels: u16,
    /// Cuadros de audio que trae: 1152 en MPEG-1, 576 en MPEG-2 y 2.5.
    samples: u32,
    mpeg1: bool,
}

impl Header {
    /// Lee una cabecera de MPEG capa III. Las otras capas no se usan para música suelta.
    fn parse(bytes: &[u8]) -> Option<Self> {
        let word = u32::from_be_bytes(bytes.get(..4)?.try_into().ok()?);
        if word >> 21 != 0x7ff || (word >> 17) & 3 != 0b01 {
            return None;
        }
        let version = (word >> 19) & 3;
        if version == 0b01 {
            return None;
        }
        let mpeg1 = version == 0b11;
        let bitrate = match ((word >> 12) & 15) as usize {
            0 | 15 => return None,
            index if mpeg1 => {
                [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320][index - 1]
            }
            index => [8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160][index - 1],
        } * 1000;
        let base_rate = [44_100, 48_000, 32_000].get(((word >> 10) & 3) as usize)?;
        let sample_rate = match version {
            0b11 => *base_rate,
            0b10 => base_rate / 2,
            _ => base_rate / 4,
        };
        let padding = (word >> 9) & 1;
        let slots = if mpeg1 { 144 } else { 72 };
        Some(Self {
            size: (slots * bitrate / sample_rate + padding) as usize,
            sample_rate,
            channels: if (word >> 6) & 3 == 3 { 1 } else { 2 },
            samples: if mpeg1 { 1152 } else { 576 },
            mpeg1,
        })
    }

    fn same_stream(&self, other: &Self) -> bool {
        self.sample_rate == other.sample_rate && self.mpeg1 == other.mpeg1
    }
}

/// Dónde está cada cuadro del archivo.
#[derive(Debug)]
pub(crate) struct Mp3Index {
    offsets: Vec<u32>,
    pub sample_rate: u32,
    pub channels: u16,
    pub samples_per_frame: u32,
    /// Cuadros de audio que agregaron el codificador y el decodificador antes de la música.
    pub delay: u64,
    /// Cuadros reales de música, si el codificador lo anotó.
    pub frames: Option<u64>,
    /// Termina antes de lo que dice su ficha, o con un cuadro por la mitad.
    pub cut: bool,
}

impl Mp3Index {
    /// Devuelve `None` si el archivo no es un MP3.
    pub fn build(source: &dyn Source) -> io::Result<Option<Self>> {
        // Las posiciones se guardan en 32 bits: alcanza para archivos de hasta 4 GB.
        if source.len() >= u64::from(LOST) {
            return Ok(None);
        }
        let mut window = Window::new(source);
        let start = skip_id3(&mut window, 0)?;
        let Some((mut at, first)) = sync(&mut window, start, start + MAX_JUNK, None)? else {
            return Ok(None);
        };

        // El primer cuadro puede ser una ficha del codificador, sin música.
        let info = InfoTag::parse(window.bytes(at, first.size)?, &first);
        if info.is_some() {
            at += first.size as u64;
        }

        let audio_start = at;
        let expected = (source.len() - at) as usize / first.size.max(1);
        let mut offsets = Vec::with_capacity(expected + 16);
        let mut cut = false;
        loop {
            match Header::parse(window.bytes(at, 4)?).filter(|header| header.same_stream(&first)) {
                Some(header) if at + header.size as u64 <= source.len() => {
                    offsets.push(at as u32);
                    at += header.size as u64;
                }
                // El último cuadro está cortado: no se puede decodificar.
                Some(_) => {
                    cut = true;
                    break;
                }
                // Otra etiqueta en el medio, de dos archivos pegados: no es música perdida.
                None if window.bytes(at, 3)? == b"ID3" => at = skip_id3(&mut window, at)?,
                None => match sync(&mut window, at, source.len(), Some(&first))? {
                    Some((found, _)) => {
                        // Se perdieron cuadros. Se estima cuántos por el tamaño del hueco, para
                        // que el resto de la canción siga en su lugar.
                        let average = (at - audio_start) as f64 / offsets.len().max(1) as f64;
                        let lost = ((found - at) as f64 / average.max(1.0)).round() as usize;
                        offsets.extend(std::iter::repeat_n(LOST, lost));
                        at = found;
                    }
                    None => break,
                },
            }
        }
        if offsets.is_empty() {
            return Ok(None);
        }

        let promised = info.as_ref().and_then(|tag| tag.frames).unwrap_or(0) as usize;
        cut |= offsets.len() < promised;
        let (delay, frames) = match info.and_then(|tag| tag.lame) {
            Some((delay, padding)) => {
                let total = offsets.len() as u64 * u64::from(first.samples);
                // 529 cuadros los agrega siempre el decodificador, además del codificador.
                (delay + 529, Some(total.saturating_sub(delay + padding)))
            }
            None => (0, None),
        };
        Ok(Some(Self {
            offsets,
            sample_rate: first.sample_rate,
            channels: first.channels,
            samples_per_frame: first.samples,
            delay,
            frames,
            cut,
        }))
    }

    pub fn total_samples(&self) -> u64 {
        self.offsets.len() as u64 * u64::from(self.samples_per_frame)
    }

    pub fn params(&self) -> AudioCodecParameters {
        let mut params = AudioCodecParameters::new();
        params.for_codec(CODEC_ID_MP3).with_sample_rate(self.sample_rate);
        params
    }
}

/// Entrega los cuadros en orden, listos para el decodificador.
pub(crate) struct Mp3Frames {
    source: Arc<dyn Source>,
    pub index: Arc<Mp3Index>,
    next: usize,
}

impl Mp3Frames {
    pub fn new(source: Arc<dyn Source>, index: Arc<Mp3Index>) -> Self {
        Self { source, index, next: 0 }
    }

    /// Se para en el cuadro que contiene la muestra `sample`.
    pub fn seek(&mut self, sample: u64) {
        self.next = (sample / u64::from(self.index.samples_per_frame)) as usize;
    }

    /// Un cuadro perdido viene vacío: suena como silencio y no corre lo que sigue.
    pub fn next_block(&mut self) -> io::Result<Option<Block>> {
        let Some(&offset) = self.index.offsets.get(self.next) else {
            return Ok(None);
        };
        let samples = u64::from(self.index.samples_per_frame);
        let start = self.next as u64 * samples;
        let mut data = Vec::new();
        if offset != LOST {
            data.resize(4, 0);
            self.source.read_at(u64::from(offset), &mut data)?;
            data.resize(Header::parse(&data).map_or(0, |header| header.size), 0);
            self.source.read_at(u64::from(offset), &mut data)?;
        }
        self.next += 1;
        Ok(Some(Block::new(start, samples, data.into_boxed_slice())))
    }
}

/// Ficha que LAME y ffmpeg escriben en el primer cuadro.
struct InfoTag {
    /// Cuántos cuadros vienen después.
    frames: Option<u32>,
    /// Muestras de relleno al principio y al final.
    lame: Option<(u64, u64)>,
}

impl InfoTag {
    fn parse(frame: &[u8], header: &Header) -> Option<Self> {
        let number = |at: usize| Some(u32::from_be_bytes(frame.get(at..at + 4)?.try_into().ok()?));
        if frame.get(36..40) == Some(b"VBRI") {
            return Some(Self { frames: number(50), lame: None });
        }
        let at = 4 + match (header.mpeg1, header.channels) {
            (true, 1) => 17,
            (true, _) => 32,
            (false, 1) => 9,
            (false, _) => 17,
        };
        if !matches!(frame.get(at..at + 4)?, b"Xing" | b"Info") {
            return None;
        }
        // Campos opcionales: cantidad de cuadros, bytes, tabla de posiciones y calidad.
        let flags = number(at + 4)?;
        let extra = [(1, 4), (2, 4), (4, 100), (8, 4)];
        let lame_at = at
            + 8
            + extra.iter().filter(|(bit, _)| flags & bit != 0).map(|(_, n)| n).sum::<usize>();
        let lame = frame.get(lame_at + 21..lame_at + 24).and_then(|bytes| {
            let packed = u32::from_be_bytes([0, bytes[0], bytes[1], bytes[2]]);
            let (delay, padding) = (u64::from(packed >> 12), u64::from(packed & 0xfff));
            // Sin codificador anotado estos bytes son ceros o basura.
            let named = frame[lame_at..lame_at + 4].iter().all(u8::is_ascii_graphic);
            (named && delay + padding > 0).then_some((delay, padding))
        });
        Some(Self { frames: number(at + 8).filter(|_| flags & 1 != 0), lame })
    }
}

/// Saltea las etiquetas ID3v2 (título, carátula) que haya en `at`.
fn skip_id3(window: &mut Window<'_>, mut at: u64) -> io::Result<u64> {
    loop {
        let bytes = window.bytes(at, 10)?;
        if bytes.len() < 10 || &bytes[..3] != b"ID3" {
            return Ok(at);
        }
        let size = bytes[6..10].iter().fold(0, |size, byte| (size << 7) | u64::from(byte & 0x7f));
        let footer = if bytes[5] & 0x10 != 0 { 10 } else { 0 };
        at += 10 + size + footer;
    }
}

/// Busca el próximo cuadro válido. Exige que después venga otro igual: dos bytes de sincronía
/// aparecen por casualidad en cualquier carátula.
fn sync(
    window: &mut Window<'_>,
    from: u64,
    to: u64,
    like: Option<&Header>,
) -> io::Result<Option<(u64, Header)>> {
    let to = to.min(window.source.len());
    let mut at = from;
    while at + 4 <= to {
        let candidate = Header::parse(window.bytes(at, 4)?)
            .filter(|header| like.is_none_or(|like| like.same_stream(header)));
        if let Some(header) = candidate {
            let next = at + header.size as u64;
            let confirmed = next == window.source.len()
                || Header::parse(window.bytes(next, 4)?)
                    .is_some_and(|following| following.same_stream(&header));
            if confirmed {
                return Ok(Some((at, header)));
            }
        }
        at += 1;
    }
    Ok(None)
}

/// Lectura con memoria intermedia: pedir de a cuatro bytes al disco sería lentísimo.
struct Window<'a> {
    source: &'a dyn Source,
    buffer: Vec<u8>,
    start: u64,
}

impl<'a> Window<'a> {
    fn new(source: &'a dyn Source) -> Self {
        Self { source, buffer: Vec::new(), start: 0 }
    }

    /// Hasta `count` bytes desde `at`; menos si termina el archivo.
    fn bytes(&mut self, at: u64, count: usize) -> io::Result<&[u8]> {
        let end = (at + count as u64).min(self.source.len());
        if at >= end {
            return Ok(&[]);
        }
        if at < self.start || end > self.start + self.buffer.len() as u64 {
            self.buffer.resize(WINDOW.max(count), 0);
            let read = self.source.read_at(at, &mut self.buffer)?;
            self.buffer.truncate(read);
            self.start = at;
        }
        let from = (at - self.start) as usize;
        let to = (from + (end - at) as usize).min(self.buffer.len());
        Ok(&self.buffer[from..to])
    }
}
