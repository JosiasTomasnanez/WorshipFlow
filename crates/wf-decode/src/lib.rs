//! Lee pistas de audio por partes y salta a la muestra exacta.
//!
//! Una canción de seis minutos con 16 pistas ocupa más de 2 GB descomprimida: no entra en la
//! memoria de un celular. [`StemReader`] decodifica solo lo que está por sonar.
//!
//! Dos garantías sostienen todo lo demás:
//!
//! - **La muestra N es siempre la misma.** Da igual llegar a ella tocando de corrido o saltando.
//!   Sin eso, después de un salto las pistas quedarían corridas entre sí.
//! - **Nada desplaza la pista.** Un tramo dañado suena como silencio del mismo largo.

mod flac;
mod mp3;
mod mp4;
mod source;

use std::sync::Arc;

use symphonia::core::audio::GenericAudioBufferRef;
use symphonia::core::codecs::audio::well_known::{CODEC_ID_AAC, CODEC_ID_FLAC};
use symphonia::core::codecs::audio::{AudioCodecParameters, AudioDecoder, AudioDecoderOptions};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, FormatReader, SeekMode, SeekTo, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::packet::Packet;
use symphonia::core::units::{Duration, TimeBase, Timestamp};

use crate::flac::{FlacBlocks, FlacIndex};
use crate::mp3::{Mp3Frames, Mp3Index};
use crate::source::Cursor;
pub use crate::source::Source;

/// Errores seguidos que se toleran antes de dar la pista por terminada.
const MAX_CONSECUTIVE_ERRORS: u32 = 64;

/// Los decodificadores de MP3 y AAC arrastran memoria de lo anterior. Después de un salto hay que
/// darles un poco de audio previo para que la primera muestra salga idéntica.
const MP3_PREROLL: u64 = 10 * 1152;
const AAC_PREROLL: u64 = 3 * 1024;

#[derive(Debug, thiserror::Error)]
pub enum DecodeError {
    #[error("el archivo no es un audio que se pueda leer")]
    Unsupported,
    #[error("el archivo está dañado: {0}")]
    Damaged(String),
    #[error("no se pudo leer el archivo: {0}")]
    Io(#[from] std::io::Error),
}

impl From<SymphoniaError> for DecodeError {
    fn from(error: SymphoniaError) -> Self {
        match error {
            SymphoniaError::IoError(error) => Self::Io(error),
            SymphoniaError::Unsupported(_) => Self::Unsupported,
            other => Self::Damaged(other.to_string()),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StemInfo {
    pub sample_rate: u32,
    /// Canales del archivo. La lectura siempre entrega estéreo.
    pub channels: u16,
    /// Duración en cuadros, sin el relleno del codificador. `None` si el archivo no la dice.
    pub frames: Option<u64>,
}

/// Una pista abierta. Se lee en orden, de a pedazos, y se puede saltar a cualquier cuadro.
pub struct StemReader {
    source: Arc<dyn Source>,
    packets: Packets,
    decoder: Box<dyn AudioDecoder>,
    info: StemInfo,
    /// Cuadros a descartar del principio. Negativo si hay que agregar silencio.
    delay: i64,
    /// Próximo cuadro que se va a entregar.
    position: u64,
    /// Silencio que falta entregar antes de `pending`.
    silence: u64,
    /// Audio decodificado que todavía no se entregó, estéreo entrelazado.
    pending: Vec<f32>,
    pending_at: usize,
    scratch: Vec<f32>,
    ended: bool,
    damaged: bool,
}

impl StemReader {
    pub fn open(source: Arc<dyn Source>) -> Result<Self, DecodeError> {
        if let Some(index) = FlacIndex::read(source.as_ref())? {
            return Self::from_flac(source, Arc::new(index));
        }
        // El MP3 también se lee aparte porque necesita índice; el resto lo resuelve Symphonia.
        let mut head = [0u8; 12];
        source.read_at(0, &mut head)?;
        let is_mp4 = &head[4..8] == b"ftyp";
        if !is_mp4 && !matches!(&head[..4], b"RIFF" | b"RF64" | b"fLaC" | b"FORM") {
            if let Some(index) = Mp3Index::build(source.as_ref())? {
                return Self::from_mp3(source, Arc::new(index));
            }
        }
        Self::from_container(source.clone()).map_err(|error| match error {
            // El índice de un M4A suele ir al final: si falta, es que la descarga se cortó.
            DecodeError::Unsupported if is_mp4 && !mp4::has_index(source.as_ref()) => {
                DecodeError::Damaged("le falta el final".into())
            }
            other => other,
        })
    }

    /// Abre otro lector independiente del mismo archivo, sin repetir el trabajo pesado.
    pub fn reopen(&self) -> Result<Self, DecodeError> {
        let source = self.source.clone();
        match &self.packets {
            Packets::Flac(blocks) => Self::from_flac(source, blocks.index.clone()),
            Packets::Mp3(frames) => Self::from_mp3(source, frames.index.clone()),
            Packets::Container(_) => Self::from_container(source),
        }
    }

    fn from_flac(source: Arc<dyn Source>, index: Arc<FlacIndex>) -> Result<Self, DecodeError> {
        let info = StemInfo {
            sample_rate: index.sample_rate,
            channels: index.channels,
            frames: Some(index.frames),
        };
        let params = index.params();
        let packets = Packets::Flac(FlacBlocks::new(source.clone(), index));
        Self::build(source, packets, &params, info, 0)
    }

    fn from_mp3(source: Arc<dyn Source>, index: Arc<Mp3Index>) -> Result<Self, DecodeError> {
        let info = StemInfo {
            sample_rate: index.sample_rate,
            channels: index.channels,
            frames: Some(index.frames.unwrap_or_else(|| index.total_samples())),
        };
        let (params, delay) = (index.params(), index.delay as i64);
        let packets = Packets::Mp3(Mp3Frames::new(source.clone(), index));
        Self::build(source, packets, &params, info, delay)
    }

    fn from_container(source: Arc<dyn Source>) -> Result<Self, DecodeError> {
        let format = probe(source.clone())?;
        let track = format.default_track(TrackType::Audio).ok_or(DecodeError::Unsupported)?;
        let params = track
            .codec_params
            .as_ref()
            .and_then(|params| params.audio())
            .ok_or(DecodeError::Unsupported)?
            .clone();
        let sample_rate =
            params.sample_rate.filter(|rate| *rate > 0).ok_or(DecodeError::Unsupported)?;
        let ticks = Ticks::new(track.time_base, sample_rate);
        let total = track
            .num_frames
            .or_else(|| track.duration.map(|duration| ticks.to_frames(duration.get())));

        let gapless = mp4::read_gapless(source.as_ref(), sample_rate);
        let delay = gapless.map_or(0, |gapless| gapless.delay);
        let frames = gapless
            .and_then(|gapless| gapless.frames)
            .or_else(|| total.map(|total| total.saturating_add_signed(-delay)));

        let info = StemInfo {
            sample_rate,
            channels: params.channels.as_ref().map_or(2, |channels| channels.count() as u16),
            frames: frames.filter(|frames| *frames > 0),
        };
        let packets = Packets::Container(Container {
            source: source.clone(),
            track_id: track.id,
            preroll: if params.codec == CODEC_ID_AAC { AAC_PREROLL } else { 0 },
            flac: params.codec == CODEC_ID_FLAC,
            ticks,
            format,
        });
        Self::build(source, packets, &params, info, delay)
    }

    fn build(
        source: Arc<dyn Source>,
        packets: Packets,
        params: &AudioCodecParameters,
        info: StemInfo,
        delay: i64,
    ) -> Result<Self, DecodeError> {
        // El relleno lo descuenta este módulo, igual para todos los formatos.
        let options = AudioDecoderOptions::default().gapless(false);
        let decoder = symphonia::default::get_codecs().make_audio_decoder(params, &options)?;
        Ok(Self {
            source,
            packets,
            decoder,
            info,
            delay,
            position: 0,
            silence: 0,
            pending: Vec::new(),
            pending_at: 0,
            scratch: Vec::new(),
            ended: false,
            damaged: false,
        })
    }

    pub fn info(&self) -> StemInfo {
        self.info
    }

    /// Si un FLAC está entero, como lo guarda la app: con todos sus bloques en el índice y el último
    /// sano. De los otros formatos no se puede saber sin leerlos completos.
    pub fn is_whole(&self) -> bool {
        match &self.packets {
            Packets::Flac(blocks) => blocks.ends_well(),
            Packets::Mp3(_) => true,
            Packets::Container(container) => !container.flac,
        }
    }

    /// Si ya se sabe, sin leerlo entero, que le falta el final. Un MP3 cortado suena bien hasta ahí.
    pub fn is_cut(&self) -> bool {
        matches!(&self.packets, Packets::Mp3(frames) if frames.index.cut)
    }

    /// Si hubo que poner silencio en lugar de un pedazo ilegible.
    pub fn damaged(&self) -> bool {
        self.damaged
    }

    /// Próximo cuadro que va a entregar [`read`](Self::read).
    pub fn position(&self) -> u64 {
        self.position
    }

    /// Deja la lectura parada justo en `frame`. Pasarse del final es válido: no queda nada.
    pub fn seek(&mut self, frame: u64) -> Result<(), DecodeError> {
        self.position = frame;
        self.silence = 0;
        self.pending.clear();
        self.pending_at = 0;
        self.ended = self.info.frames.is_some_and(|total| frame >= total);
        if self.ended {
            return Ok(());
        }
        self.decoder.reset();
        let raw = frame.saturating_add_signed(self.delay);
        if !self.packets.seek(raw)? {
            self.ended = true;
        }
        Ok(())
    }

    /// Llena `out` con cuadros estéreo entrelazados y devuelve cuántos entregó. Son menos de los
    /// pedidos solo cuando termina la pista.
    pub fn read(&mut self, out: &mut [f32]) -> Result<usize, DecodeError> {
        let mut wanted = out.len() / 2;
        if let Some(total) = self.info.frames {
            wanted = wanted.min(total.saturating_sub(self.position) as usize);
        }
        let mut done = 0;
        while done < wanted {
            let left = wanted - done;
            if self.silence > 0 {
                let count = left.min(self.silence as usize);
                out[done * 2..(done + count) * 2].fill(0.0);
                self.silence -= count as u64;
                self.advance(count, &mut done);
                continue;
            }
            let ready = &self.pending[self.pending_at..];
            if !ready.is_empty() {
                let count = left.min(ready.len() / 2);
                out[done * 2..(done + count) * 2].copy_from_slice(&ready[..count * 2]);
                self.pending_at += count * 2;
                self.advance(count, &mut done);
                continue;
            }
            if self.ended {
                break;
            }
            self.decode_next()?;
        }
        Ok(done)
    }

    fn advance(&mut self, count: usize, done: &mut usize) {
        self.position += count as u64;
        *done += count;
    }

    /// Decodifica un paquete y deja lo que haga falta en `pending`, en su lugar exacto.
    fn decode_next(&mut self) -> Result<(), DecodeError> {
        self.pending.clear();
        self.pending_at = 0;
        let Some(block) = self.packets.next()? else {
            self.ended = true;
            return Ok(());
        };

        let start = block.start as i64 - self.delay;
        let mut frames = block.frames;
        let mut audible = true;
        match self.decoder.decode(&block.packet) {
            Ok(buffer) => {
                frames = buffer.frames() as u64;
                to_stereo(&buffer, &mut self.scratch, &mut self.pending);
                if let Packets::Flac(FlacBlocks { index, .. }) = &self.packets {
                    if index.louder != 1.0 {
                        self.pending.iter_mut().for_each(|sample| *sample *= index.louder);
                    }
                }
            }
            // En vivo no sirve de nada frenar por un pedazo ilegible.
            Err(_) => audible = false,
        }

        let end = start + frames as i64;
        let position = self.position as i64;
        if end <= position {
            self.pending.clear();
            return Ok(());
        }
        // Muchos MP3 empiezan con un bloque que necesita del anterior, y no es un daño.
        let past_start = start > i64::from(self.info.sample_rate / 10);
        if start > position {
            self.silence = (start - position) as u64;
            // Falta un pedazo, salvo que sea el silencio con el que empiezan algunas pistas.
            self.damaged |= past_start && block.start > 0;
        }
        let skip = (position - start).max(0) as usize;
        if audible {
            self.pending_at = skip * 2;
        } else {
            self.silence += frames - skip as u64;
            self.damaged |= past_start;
        }
        Ok(())
    }
}

/// Un paquete comprimido con su lugar en la línea de tiempo del archivo.
struct Block {
    packet: Packet,
    start: u64,
    frames: u64,
}

impl Block {
    fn new(start: u64, frames: u64, data: Box<[u8]>) -> Self {
        let packet = Packet::new(0, Timestamp::new(start as i64), Duration::from(frames), data);
        Self { packet, start, frames }
    }
}

enum Packets {
    Flac(FlacBlocks),
    Mp3(Mp3Frames),
    Container(Container),
}

struct Container {
    source: Arc<dyn Source>,
    format: Box<dyn FormatReader>,
    track_id: u32,
    preroll: u64,
    /// Hay que volver a abrir el archivo en cada salto.
    flac: bool,
    ticks: Ticks,
}

impl Packets {
    /// Devuelve `false` si el punto está más allá del final.
    fn seek(&mut self, raw: u64) -> Result<bool, DecodeError> {
        match self {
            Self::Flac(blocks) => blocks.seek(raw),
            Self::Mp3(frames) => frames.seek(raw.saturating_sub(MP3_PREROLL)),
            Self::Container(container) => return container.seek(raw),
        }
        Ok(true)
    }

    fn next(&mut self) -> Result<Option<Block>, DecodeError> {
        match self {
            Self::Flac(blocks) => Ok(blocks.next_block()?),
            Self::Mp3(frames) => Ok(frames.next_block()?),
            Self::Container(container) => container.next(),
        }
    }
}

fn probe(source: Arc<dyn Source>) -> Result<Box<dyn FormatReader>, DecodeError> {
    let stream = MediaSourceStream::new(Box::new(Cursor::new(source)), Default::default());
    let (format, metadata) = (FormatOptions::default(), MetadataOptions::default());
    Ok(symphonia::default::get_probe().probe(&Hint::new(), stream, format, metadata)?)
}

impl Container {
    fn seek(&mut self, raw: u64) -> Result<bool, DecodeError> {
        // Al volver hacia atrás, el lector de FLAC compara cada bloque con el último que leyó
        // antes del salto y descarta los que no vienen después. Uno nuevo no recuerda nada.
        if self.flac {
            self.format = probe(self.source.clone())?;
        }
        // Tampoco encuentra el último bloque si es muy grande, como pasa con 24 bits: llega al
        // final del archivo buscándolo. Arrancar un poco antes siempre funciona, porque lo que
        // sobra se descarta al decodificar.
        for back in [0, 1 << 14, 1 << 18, u64::MAX] {
            let from = raw.saturating_sub(self.preroll.saturating_add(back));
            let ts = Timestamp::new(self.ticks.at(from) as i64);
            let to = SeekTo::Timestamp { ts, track_id: self.track_id };
            match self.format.seek(SeekMode::Accurate, to) {
                Ok(_) => return Ok(true),
                Err(SymphoniaError::IoError(error))
                    if error.kind() == std::io::ErrorKind::UnexpectedEof => {}
                Err(SymphoniaError::SeekError(_)) => return Ok(false),
                Err(error) => return Err(error.into()),
            }
        }
        Ok(false)
    }

    fn next(&mut self) -> Result<Option<Block>, DecodeError> {
        let mut errors = 0;
        loop {
            match self.format.next_packet() {
                Ok(Some(packet)) if packet.track_id == self.track_id => {
                    let start = self.ticks.to_frames(packet.pts.get().max(0) as u64);
                    let frames = self.ticks.to_frames(packet.block_dur().get());
                    return Ok(Some(Block { packet, start, frames }));
                }
                Ok(Some(_)) => {}
                Ok(None) => return Ok(None),
                Err(SymphoniaError::IoError(error))
                    if error.kind() == std::io::ErrorKind::UnexpectedEof =>
                {
                    return Ok(None);
                }
                // Un pedazo ilegible se saltea; el hueco queda como silencio.
                Err(SymphoniaError::DecodeError(_)) if errors < MAX_CONSECUTIVE_ERRORS => {
                    errors += 1;
                }
                Err(SymphoniaError::DecodeError(_)) => return Ok(None),
                Err(error) => return Err(error.into()),
            }
        }
    }
}

/// Convierte entre la unidad de tiempo del archivo y cuadros de audio.
#[derive(Clone, Copy)]
struct Ticks {
    /// Cuadros por tic, como fracción.
    numer: u64,
    denom: u64,
}

impl Ticks {
    fn new(base: Option<TimeBase>, sample_rate: u32) -> Self {
        match base {
            Some(base) => Self {
                numer: u64::from(base.numer.get()) * u64::from(sample_rate),
                denom: u64::from(base.denom.get()),
            },
            None => Self { numer: 1, denom: 1 },
        }
    }

    fn to_frames(self, ticks: u64) -> u64 {
        if self.numer == self.denom {
            return ticks;
        }
        let scaled = u128::from(ticks) * u128::from(self.numer) + u128::from(self.denom) / 2;
        (scaled / u128::from(self.denom)) as u64
    }

    /// Tic en el que cae un cuadro.
    fn at(self, frames: u64) -> u64 {
        if self.numer == self.denom {
            return frames;
        }
        (u128::from(frames) * u128::from(self.denom) / u128::from(self.numer)) as u64
    }
}

/// Deja el bloque en estéreo: el mono se duplica y de más de dos canales se usan los primeros.
fn to_stereo(buffer: &GenericAudioBufferRef<'_>, scratch: &mut Vec<f32>, out: &mut Vec<f32>) {
    match buffer.num_planes() {
        2 => buffer.copy_to_vec_interleaved(out),
        1 => {
            buffer.copy_to_vec_interleaved(scratch);
            out.extend(scratch.iter().flat_map(|sample| [*sample, *sample]));
        }
        0 => {}
        channels => {
            buffer.copy_to_vec_interleaved(scratch);
            out.extend(scratch.chunks_exact(channels).flat_map(|frame| [frame[0], frame[1]]));
        }
    }
}
