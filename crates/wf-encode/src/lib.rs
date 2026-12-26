//! Guarda pistas en FLAC, de a pedazos y sin pérdida.
//!
//! Un WAV ocupa el doble que un FLAC y suena igual. Además, cada archivo sale con un índice que
//! apunta a todos sus bloques: saltar al puente no obliga a buscar por el archivo.

use std::io;

use flacenc::bitsink::ByteSink;
use flacenc::component::{BitRepr, StreamInfo};
use flacenc::config;
use flacenc::error::{Verified, Verify};
use flacenc::source::{Context, Fill, FrameBuf};

/// Cuadros por bloque: unos 93 ms a 44,1 kHz.
const BLOCK: usize = 4096;
const STREAM_INFO_LEN: usize = 34;
const SEEK_POINT_LEN: usize = 18;
/// Con esta marca se anota cuánto más fuerte hay que leer un archivo. La conoce `wf-decode`.
const LOUDER: &[u8; 4] = b"wflo";

/// Dónde se escribe. En el navegador es un archivo de OPFS; en las pruebas, un `Vec<u8>`.
pub trait Sink {
    fn write_at(&mut self, offset: u64, data: &[u8]) -> io::Result<()>;
}

/// Para quedarse con el destino aunque se deje de escribir a la mitad.
impl<S: Sink + ?Sized> Sink for &mut S {
    fn write_at(&mut self, offset: u64, data: &[u8]) -> io::Result<()> {
        (**self).write_at(offset, data)
    }
}

impl Sink for Vec<u8> {
    fn write_at(&mut self, offset: u64, data: &[u8]) -> io::Result<()> {
        let start = offset as usize;
        if self.len() < start + data.len() {
            self.resize(start + data.len(), 0);
        }
        self[start..start + data.len()].copy_from_slice(data);
        Ok(())
    }
}

pub struct FlacWriter<S: Sink> {
    sink: S,
    config: Verified<config::Encoder>,
    info: StreamInfo,
    sample_rate: u32,
    channels: usize,
    bits: u32,
    room: u8,
    /// Muestras que todavía no completan un bloque.
    pending: Vec<i32>,
    block: FrameBuf,
    digest: Context,
    /// De cada bloque: primer cuadro, posición desde el primer bloque y cantidad de cuadros.
    index: Vec<(u64, u64, u16)>,
    index_capacity: usize,
    frames: u64,
    written: u64,
    smallest_block: usize,
    largest_block: usize,
}

impl<S: Sink> FlacWriter<S> {
    /// `expected_frames` reserva lugar para el índice. Conviene pasarse: si al final hay más audio
    /// del previsto el archivo es válido, pero saltar en él es más lento.
    ///
    /// La app usa siempre 16 bits. Con 24, un pasaje fuerte puede ocupar decenas de veces más de lo que
    /// debería, y no hay quien lo lea.
    pub fn new(
        sink: S,
        sample_rate: u32,
        channels: usize,
        bits: u32,
        expected_frames: u64,
    ) -> io::Result<Self> {
        let info =
            StreamInfo::new(sample_rate as usize, channels, bits as usize).map_err(invalid)?;
        let mut writer = Self {
            sink,
            config: fast_config()?,
            info,
            sample_rate,
            channels,
            bits,
            room: 1,
            pending: Vec::with_capacity(BLOCK * channels * 2),
            block: FrameBuf::with_size(channels, BLOCK).map_err(invalid)?,
            digest: Context::new(bits as usize, channels),
            index: Vec::new(),
            index_capacity: expected_frames.div_ceil(BLOCK as u64).min(1 << 19) as usize,
            frames: 0,
            written: 0,
            smallest_block: usize::MAX,
            largest_block: 0,
        };
        // La marca de FLAC se pone recién al cerrar: si la app se cierra a mitad de camino, el
        // archivo no se puede confundir con uno completo.
        writer.sink.write_at(0, &[0; 4])?;
        Ok(writer)
    }

    /// Para una pista con picos hasta `times` veces más altos que el máximo de un archivo. Se la guarda
    /// así de más baja y queda anotado, para que al leerla vuelva a su volumen.
    pub fn with_room(self, times: u8) -> Self {
        Self { room: times.max(1), ..self }
    }

    /// Agrega audio entrelazado, entre -1 y 1. Lo que se pase se recorta.
    pub fn write(&mut self, samples: &[f32]) -> io::Result<()> {
        let full = (1_i64 << (self.bits - 1)) as f32;
        let (low, high) = (-full, full - 1.0);
        let scale = full / f32::from(self.room);
        for chunk in samples.chunks(BLOCK * self.channels) {
            self.pending.extend(
                chunk.iter().map(|sample| (sample * scale).round().clamp(low, high) as i32),
            );
            while self.pending.len() >= BLOCK * self.channels {
                self.write_block(BLOCK)?;
            }
        }
        Ok(())
    }

    /// Cierra el archivo y devuelve el destino. Una pista sin audio es un error.
    pub fn finish(mut self) -> io::Result<S> {
        let left = self.pending.len() / self.channels;
        if left > 0 {
            self.write_block(left)?;
        }
        if self.frames == 0 {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "la pista está vacía"));
        }
        self.write_header()?;
        Ok(self.sink)
    }

    fn write_block(&mut self, frames: usize) -> io::Result<()> {
        let samples = frames * self.channels;
        self.block.fill_interleaved(&self.pending[..samples]).map_err(invalid)?;
        self.digest.fill_interleaved(&self.pending[..samples]).map_err(invalid)?;
        self.pending.drain(..samples);

        let number = (self.frames / BLOCK as u64) as usize;
        let frame = flacenc::encode_fixed_size_frame(&self.config, &self.block, number, &self.info)
            .map_err(invalid)?;
        let mut bytes = ByteSink::with_capacity(frame.count_bits());
        frame.write(&mut bytes).map_err(invalid)?;
        let bytes = bytes.as_slice();

        self.sink.write_at(self.audio_start() + self.written, bytes)?;
        if self.index.len() < self.index_capacity {
            self.index.push((self.frames, self.written, frames as u16));
        }
        self.smallest_block = self.smallest_block.min(bytes.len());
        self.largest_block = self.largest_block.max(bytes.len());
        self.written += bytes.len() as u64;
        self.frames += frames as u64;
        Ok(())
    }

    fn audio_start(&self) -> u64 {
        let note = if self.room > 1 { 4 + LOUDER.len() + 1 } else { 0 };
        (4 + 4 + STREAM_INFO_LEN + note + 4 + SEEK_POINT_LEN * self.index_capacity) as u64
    }

    /// Escribe la cabecera en el lugar que quedó reservado al principio.
    fn write_header(&mut self) -> io::Result<()> {
        let mut out = Vec::with_capacity(self.audio_start() as usize);
        out.extend_from_slice(b"fLaC");

        out.extend_from_slice(&block_header(0, STREAM_INFO_LEN, false));
        out.extend_from_slice(&(BLOCK as u16).to_be_bytes());
        out.extend_from_slice(&(BLOCK as u16).to_be_bytes());
        out.extend_from_slice(&(self.smallest_block as u32).to_be_bytes()[1..]);
        out.extend_from_slice(&(self.largest_block as u32).to_be_bytes()[1..]);
        // 20 bits de frecuencia, 3 de canales, 5 de resolución y 36 de duración.
        let packed = u64::from(self.sample_rate) << 44
            | (self.channels as u64 - 1) << 41
            | u64::from(self.bits - 1) << 36
            | (self.frames & 0xf_ffff_ffff);
        out.extend_from_slice(&packed.to_be_bytes());
        out.extend_from_slice(&self.digest.md5_digest());

        if self.room > 1 {
            out.extend_from_slice(&block_header(2, LOUDER.len() + 1, false));
            out.extend_from_slice(LOUDER);
            out.push(self.room);
        }

        out.extend_from_slice(&block_header(3, SEEK_POINT_LEN * self.index_capacity, true));
        for n in 0..self.index_capacity {
            // Los lugares sin usar se marcan con unos, como pide el formato.
            let (frame, offset, count) = self.index.get(n).copied().unwrap_or((u64::MAX, 0, 0));
            out.extend_from_slice(&frame.to_be_bytes());
            out.extend_from_slice(&offset.to_be_bytes());
            out.extend_from_slice(&count.to_be_bytes());
        }
        self.sink.write_at(0, &out)
    }
}

/// Casi cinco veces más rápido que lo que trae por defecto, a cambio de archivos un 5 % más
/// grandes. Con 16 pistas es la diferencia entre esperar segundos o minutos.
fn fast_config() -> io::Result<Verified<config::Encoder>> {
    let mut config = config::Encoder::default();
    config.subframe_coding.use_lpc = false;
    config.stereo_coding.use_leftside = false;
    config.stereo_coding.use_rightside = false;
    config.into_verified().map_err(|(_, error)| invalid(error))
}

fn block_header(kind: u8, len: usize, last: bool) -> [u8; 4] {
    let mut header = (len as u32).to_be_bytes();
    header[0] = kind | if last { 0x80 } else { 0 };
    header
}

fn invalid(error: impl std::error::Error) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, error.to_string())
}
