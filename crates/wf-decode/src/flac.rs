//! Acceso directo a los bloques de un FLAC que trae su índice completo, como los de `wf-encode`.
//!
//! El lector de Symphonia busca cada bloque tanteando el archivo, y cuando se vuelve hacia atrás
//! puede perder justo el que se le pidió. Con el índice completo no hay nada que buscar.

use std::io;
use std::sync::Arc;

use symphonia::core::checksum::Crc16Ansi;
use symphonia::core::codecs::audio::well_known::CODEC_ID_FLAC;
use symphonia::core::codecs::audio::AudioCodecParameters;
use symphonia::core::io::Monitor;

use crate::source::Source;
use crate::Block;

const STREAM_INFO_LEN: usize = 34;
const SEEK_POINT_LEN: usize = 18;
/// Con esta marca anota `wf-encode` cuánto más fuerte hay que leer un archivo.
const LOUDER: &[u8; 4] = b"wflo";
/// Ningún bloque válido pesa más que esto: 8 canales de 32 bits con el bloque más largo.
const MAX_BLOCK_BYTES: u64 = 65_535 * 8 * 4 + 4096;

#[derive(Debug)]
pub(crate) struct FlacIndex {
    pub sample_rate: u32,
    pub channels: u16,
    pub frames: u64,
    /// Por cuánto multiplicar lo que se lee: las pistas rehechas en otro tono tienen picos que no entran
    /// en un archivo, y se guardan más bajas.
    pub louder: f32,
    stream_info: Box<[u8]>,
    /// Primer cuadro y posición en el archivo de cada bloque. El último marca el final.
    edges: Vec<(u64, u64)>,
}

impl FlacIndex {
    /// Devuelve `None` si no es un FLAC o si el índice no cubre todos los bloques.
    pub fn read(source: &dyn Source) -> io::Result<Option<Self>> {
        let mut magic = [0u8; 4];
        source.read_at(0, &mut magic)?;
        if &magic != b"fLaC" {
            return Ok(None);
        }

        let mut stream_info = None;
        let mut points = Vec::new();
        let mut louder = 1.0;
        let mut at = 4;
        loop {
            let mut header = [0u8; 4];
            if source.read_at(at, &mut header)? < header.len() {
                return Ok(None);
            }
            let len = u32::from_be_bytes([0, header[1], header[2], header[3]]) as usize;
            at += 4;
            match header[0] & 0x7f {
                0 if len == STREAM_INFO_LEN => stream_info = Some(read_block(source, at, len)?),
                2 if len == LOUDER.len() + 1 => {
                    if let Some([times]) = read_block(source, at, len)?.strip_prefix(LOUDER) {
                        louder = f32::from((*times).max(1));
                    }
                }
                3 => points = read_block(source, at, len)?,
                _ => {}
            }
            at += len as u64;
            if header[0] & 0x80 != 0 {
                break;
            }
        }
        let index = stream_info.and_then(|info| Self::build(info, &points, at, source.len()));
        Ok(index.map(|index| Self { louder, ..index }))
    }

    fn build(stream_info: Vec<u8>, points: &[u8], audio_start: u64, end: u64) -> Option<Self> {
        // 20 bits de frecuencia, 3 de canales, 5 de resolución y 36 de duración.
        let packed = u64::from_be_bytes(stream_info.get(10..18)?.try_into().ok()?);
        let frames = packed & 0xf_ffff_ffff;
        let sample_rate = (packed >> 44) as u32;

        let mut edges = Vec::with_capacity(points.len() / SEEK_POINT_LEN + 1);
        let mut expected = 0;
        for point in points.chunks_exact(SEEK_POINT_LEN) {
            let frame = u64::from_be_bytes(point[..8].try_into().ok()?);
            let offset = u64::from_be_bytes(point[8..16].try_into().ok()?);
            let count = u16::from_be_bytes(point[16..].try_into().ok()?);
            // Los lugares sin usar se marcan con unos y van al final.
            if frame == u64::MAX {
                break;
            }
            if frame != expected || count == 0 {
                return None;
            }
            edges.push((frame, audio_start.checked_add(offset)?));
            expected += u64::from(count);
        }
        edges.push((expected, end));

        let sane = edges.windows(2).all(|pair| {
            pair[1]
                .1
                .checked_sub(pair[0].1)
                .is_some_and(|size| (1..=MAX_BLOCK_BYTES).contains(&size))
        });
        let complete = frames > 0 && expected == frames && edges[0].1 == audio_start;
        (sample_rate > 0 && sane && complete).then(|| Self {
            sample_rate,
            channels: ((packed >> 41) & 7) as u16 + 1,
            frames,
            louder: 1.0,
            stream_info: stream_info.into_boxed_slice(),
            edges,
        })
    }

    pub fn params(&self) -> AudioCodecParameters {
        let mut params = AudioCodecParameters::new();
        params
            .for_codec(CODEC_ID_FLAC)
            .with_sample_rate(self.sample_rate)
            .with_extra_data(self.stream_info.clone());
        params
    }
}

fn read_block(source: &dyn Source, at: u64, len: usize) -> io::Result<Vec<u8>> {
    let mut data = vec![0; len];
    let read = source.read_at(at, &mut data)?;
    data.truncate(read);
    Ok(data)
}

/// Entrega los bloques en orden, listos para el decodificador.
pub(crate) struct FlacBlocks {
    source: Arc<dyn Source>,
    pub index: Arc<FlacIndex>,
    next: usize,
}

impl FlacBlocks {
    pub fn new(source: Arc<dyn Source>, index: Arc<FlacIndex>) -> Self {
        Self { source, index, next: 0 }
    }

    /// Se para en el bloque que contiene el cuadro `frame`.
    pub fn seek(&mut self, frame: u64) {
        self.next = self.index.edges.partition_point(|edge| edge.0 <= frame).saturating_sub(1);
    }

    /// Si el último bloque está sano. A un archivo que quedó a medio guardar le falta el final.
    pub fn ends_well(&self) -> bool {
        let [.., (_, from), (_, to)] = self.index.edges.as_slice() else { return false };
        read_block(self.source.as_ref(), *from, (to - from) as usize)
            .is_ok_and(|block| is_intact(&block))
    }

    /// Un bloque dañado viene vacío: suena como silencio y no corre lo que sigue.
    pub fn next_block(&mut self) -> io::Result<Option<Block>> {
        let Some(&[(start, from), (end, to)]) = self.index.edges.get(self.next..self.next + 2)
        else {
            return Ok(None);
        };
        let mut data = vec![0; (to - from) as usize];
        let read = self.source.read_at(from, &mut data)?;
        self.next += 1;
        if read < data.len() || !is_intact(&data) {
            data.clear();
        }
        Ok(Some(Block::new(start, end - start, data.into_boxed_slice())))
    }
}

/// Cada bloque termina con su suma de control. Un bloque dañado sin detectar sonaría como un
/// golpe de ruido a todo volumen. También se mira cómo empieza: la suma de puros ceros es cero, y un
/// pedazo en blanco pasaría por bueno.
fn is_intact(block: &[u8]) -> bool {
    let Some((content @ [0xff, 0xf8..=0xfb, ..], sum)) = block.split_last_chunk::<2>() else {
        return false;
    };
    let mut crc = Crc16Ansi::new(0);
    crc.process_buf_bytes(content);
    crc.crc() == u16::from_be_bytes(*sum)
}
