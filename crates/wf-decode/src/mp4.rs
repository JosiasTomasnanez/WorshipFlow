//! Relleno inicial de los archivos M4A.
//!
//! El codificador AAC agrega silencio antes de la primera muestra: 1024 cuadros con ffmpeg, 2112
//! con las herramientas de Apple. Symphonia no lo descuenta, así que un M4A sonaría entre 20 y
//! 50 ms tarde respecto de un WAV o del click. El dato viene en la lista de edición (`elst`) o en
//! la etiqueta `iTunSMPB` que escribe iTunes.

use crate::source::Source;

/// Una carátula grande puede ocupar varios megas; más que esto es un archivo dañado.
const MAX_MOOV: u64 = 64 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Gapless {
    /// Cuadros a descartar del principio. Negativo si hay que agregar silencio.
    pub delay: i64,
    /// Cuadros reales de música, si el archivo lo dice con exactitud.
    pub frames: Option<u64>,
}

pub(crate) fn read_gapless(source: &dyn Source, sample_rate: u32) -> Option<Gapless> {
    let moov = read_moov(source)?;
    itunes_gapless(&moov).or_else(|| edit_list_gapless(&moov, sample_rate))
}

pub(crate) fn has_index(source: &dyn Source) -> bool {
    read_moov(source).is_some()
}

fn read_moov(source: &dyn Source) -> Option<Vec<u8>> {
    let mut offset = 0;
    while offset + 8 <= source.len() {
        let mut header = [0u8; 16];
        let got = source.read_at(offset, &mut header).ok()?;
        let (header_len, size) = match u32_at(&header, 0)? {
            0 => (8, source.len() - offset),
            1 if got == 16 => (16, u64_at(&header, 8)?),
            size => (8, u64::from(size)),
        };
        if size < header_len {
            return None;
        }
        if &header[4..8] == b"moov" {
            let body = size - header_len;
            if body > MAX_MOOV {
                return None;
            }
            let mut moov = vec![0; body as usize];
            let read = source.read_at(offset + header_len, &mut moov).ok()?;
            return (read == moov.len()).then_some(moov);
        }
        offset = offset.checked_add(size)?;
    }
    None
}

/// Recorre las cajas de `data` como pares (tipo, contenido).
fn boxes(mut data: &[u8]) -> impl Iterator<Item = (&[u8], &[u8])> {
    std::iter::from_fn(move || {
        let size = u32_at(data, 0)?;
        let kind = data.get(4..8)?;
        let (header_len, size) = match size {
            0 => (8, data.len()),
            1 => (16, usize::try_from(u64_at(data, 8)?).ok()?),
            size => (8, size as usize),
        };
        let body = data.get(header_len..size)?;
        data = &data[size..];
        Some((kind, body))
    })
}

fn find<'a>(data: &'a [u8], kind: &[u8; 4]) -> Option<&'a [u8]> {
    boxes(data).find(|(found, _)| found == kind).map(|(_, body)| body)
}

fn itunes_gapless(moov: &[u8]) -> Option<Gapless> {
    let meta = find(find(moov, b"udta")?, b"meta")?;
    // En MP4 la caja `meta` empieza con cuatro bytes de versión; en QuickTime, no.
    let list = find(meta.get(4..)?, b"ilst").or_else(|| find(meta, b"ilst"))?;
    boxes(list).filter(|(kind, _)| kind == b"----").find_map(|(_, item)| {
        let name = find(item, b"name")?.get(4..)?;
        if name != b"iTunSMPB" {
            return None;
        }
        // " 00000000 00000840 000001C4 0000000000BE9A80 …": reservado, retardo, relleno, cuadros.
        let text = std::str::from_utf8(find(item, b"data")?.get(8..)?).ok()?;
        let mut fields =
            text.split_ascii_whitespace().map(|field| u64::from_str_radix(field, 16).ok());
        let delay = fields.nth(1)??;
        let frames = fields.nth(1)??;
        (delay < 1 << 16 && frames > 0)
            .then_some(Gapless { delay: delay as i64, frames: Some(frames) })
    })
}

fn edit_list_gapless(moov: &[u8], sample_rate: u32) -> Option<Gapless> {
    let movie_scale = timescale(find(moov, b"mvhd")?)?;
    let audio = boxes(moov).filter(|(kind, _)| kind == b"trak").find_map(|(_, trak)| {
        let media = find(trak, b"mdia")?;
        (find(media, b"hdlr")?.get(8..12)? == b"soun").then_some((trak, media))
    });
    let (trak, media) = audio?;
    let media_scale = timescale(find(media, b"mdhd")?)?;
    let edits = find(find(trak, b"edts")?, b"elst")?;

    let mut lead = 0;
    for (duration, media_time) in edit_entries(edits) {
        if media_time < 0 {
            // Tramo vacío: la pista empieza más tarde.
            lead += rescale(duration, sample_rate, movie_scale);
            continue;
        }
        let skip = rescale(media_time as u64, sample_rate, media_scale);
        // La duración viene en una escala gruesa (milisegundos): sirve como referencia, no como
        // cantidad exacta. Por eso no se informa.
        return Some(Gapless { delay: skip as i64 - lead as i64, frames: None });
    }
    None
}

fn timescale(header: &[u8]) -> Option<u32> {
    let at = if *header.first()? == 1 { 20 } else { 12 };
    u32_at(header, at).filter(|scale| *scale > 0)
}

fn edit_entries(elst: &[u8]) -> Vec<(u64, i64)> {
    let wide = elst.first() == Some(&1);
    let size = if wide { 20 } else { 12 };
    let count = u32_at(elst, 4).unwrap_or(0) as usize;
    elst.get(8..)
        .unwrap_or_default()
        .chunks_exact(size)
        .take(count)
        .filter_map(|entry| {
            Some(if wide {
                (u64_at(entry, 0)?, u64_at(entry, 8)? as i64)
            } else {
                (u64::from(u32_at(entry, 0)?), i64::from(u32_at(entry, 4)? as i32))
            })
        })
        .collect()
}

fn rescale(value: u64, to: u32, from: u32) -> u64 {
    ((u128::from(value) * u128::from(to) + u128::from(from) / 2) / u128::from(from)) as u64
}

fn u32_at(data: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes(data.get(at..at + 4)?.try_into().ok()?))
}

fn u64_at(data: &[u8], at: usize) -> Option<u64> {
    Some(u64::from_be_bytes(data.get(at..at + 8)?.try_into().ok()?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn atom(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
        let mut out = ((body.len() + 8) as u32).to_be_bytes().to_vec();
        out.extend_from_slice(kind);
        out.extend_from_slice(body);
        out
    }

    fn header_with_timescale(scale: u32) -> Vec<u8> {
        let mut body = vec![0; 12];
        body.extend_from_slice(&scale.to_be_bytes());
        body.extend_from_slice(&[0; 8]);
        body
    }

    fn file(edits: &[(u32, i32)], extra: &[u8]) -> Vec<u8> {
        let mut elst = vec![0, 0, 0, 0];
        elst.extend_from_slice(&(edits.len() as u32).to_be_bytes());
        for (duration, media_time) in edits {
            elst.extend_from_slice(&duration.to_be_bytes());
            elst.extend_from_slice(&media_time.to_be_bytes());
            elst.extend_from_slice(&[0, 1, 0, 0]);
        }
        let handler = [&[0; 8][..], b"soun", &[0; 12]].concat();
        let media =
            [atom(b"mdhd", &header_with_timescale(44_100)), atom(b"hdlr", &handler)].concat();
        let track = [atom(b"edts", &atom(b"elst", &elst)), atom(b"mdia", &media)].concat();
        let moov =
            [atom(b"mvhd", &header_with_timescale(1000)), atom(b"trak", &track), extra.to_vec()]
                .concat();
        [atom(b"ftyp", b"M4A \0\0\0\0"), atom(b"mdat", &[7; 100]), atom(b"moov", &moov)].concat()
    }

    fn itunes_tag(text: &str) -> Vec<u8> {
        let item = [
            atom(b"mean", b"\0\0\0\0com.apple.iTunes"),
            atom(b"name", b"\0\0\0\0iTunSMPB"),
            atom(b"data", &[&[0, 0, 0, 1, 0, 0, 0, 0], text.as_bytes()].concat()),
        ]
        .concat();
        let list = atom(b"ilst", &atom(b"----", &item));
        atom(b"udta", &atom(b"meta", &[&[0; 4][..], &list].concat()))
    }

    #[test]
    fn reads_the_edit_list_that_ffmpeg_writes() {
        let gapless = read_gapless(&file(&[(5000, 1024)], &[]), 44_100);
        assert_eq!(gapless, Some(Gapless { delay: 1024, frames: None }));
    }

    #[test]
    fn an_empty_edit_adds_silence_instead_of_removing_audio() {
        let gapless = read_gapless(&file(&[(100, -1), (5000, 1024)], &[]), 44_100);
        assert_eq!(gapless, Some(Gapless { delay: 1024 - 4410, frames: None }));
    }

    #[test]
    fn the_itunes_tag_wins_because_it_is_exact() {
        let tag = itunes_tag(" 00000000 00000840 000001C4 0000000000BE9A80 00000000 00000000");
        let gapless = read_gapless(&file(&[(5000, 1024)], &tag), 44_100);
        assert_eq!(gapless, Some(Gapless { delay: 2112, frames: Some(0xBE_9A80) }));
    }

    #[test]
    fn a_broken_itunes_tag_falls_back_to_the_edit_list() {
        let gapless = read_gapless(&file(&[(5000, 2112)], &itunes_tag("basura")), 44_100);
        assert_eq!(gapless, Some(Gapless { delay: 2112, frames: None }));
    }

    #[test]
    fn damaged_files_never_panic() {
        let good = file(&[(5000, 1024)], &itunes_tag(" 0 840 1C4 BE9A80"));
        for cut in 0..good.len() {
            let _ = read_gapless(&good[..cut].to_vec(), 44_100);
        }
        for at in 0..good.len() {
            for value in [0x00, 0x01, 0x7f, 0xff] {
                let mut bad = good.clone();
                bad[at] = value;
                let _ = read_gapless(&bad, 44_100);
            }
        }
    }
}
