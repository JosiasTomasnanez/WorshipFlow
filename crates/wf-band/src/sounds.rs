//! Los instrumentos grabados. El paquete lo arma `scripts/build-instruments.mjs`: una lista adelante, y
//! atrás las grabaciones comprimidas.

use std::collections::BTreeMap;
use std::ops::Range;

use serde::Deserialize;
use symphonia::core::codecs::audio::well_known::CODEC_ID_VORBIS;
use symphonia::core::codecs::audio::{AudioCodecParameters, AudioDecoder, AudioDecoderOptions};
use symphonia::core::packet::Packet;
use symphonia::core::units::{Duration, Timestamp};
use symphonia::default::codecs::VorbisDecoder;

use crate::loudness::loudness;
use crate::sampler::TAPS;

/// El paquete no es el que esta versión espera, o llegó cortado.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[error("los instrumentos están dañados")]
pub struct Broken;

#[derive(Debug, Deserialize)]
struct List {
    /// Cómo se comprimió: lo necesita quien descomprime. Es igual para casi todas.
    heads: Vec<(usize, usize)>,
    voices: BTreeMap<String, Vec<Recorded>>,
}

#[derive(Debug, Deserialize)]
struct Recorded {
    note: u8,
    /// Cuánto hay que correrla para que quede afinada, en centésimas de semitono.
    cents: f64,
    /// El pedazo que se repite para sostenerla.
    #[serde(rename = "loop")]
    looped: Option<(usize, usize)>,
    sides: Vec<Side>,
}

#[derive(Debug, Deserialize)]
struct Side {
    head: usize,
    at: usize,
    bytes: usize,
    frames: usize,
    rate: u32,
}

/// Una nota grabada, lista para tocar.
pub struct Sound {
    /// La nota que suena, con lo que tenga de desafinada.
    pub note: f64,
    pub rate: f64,
    /// Uno o dos lados, con `PAD` muestras de silencio adelante.
    pub sides: Vec<Vec<f32>>,
    pub looped: Option<Range<usize>>,
    /// Cuántos cuadros pasan hasta que se la oye golpear. Una maraca tarda; un bombo, casi nada.
    pub lead: usize,
    /// Por cuánto multiplicarla para que todas las de su instrumento se oigan igual de fuertes.
    pub gain: f32,
}

/// Las notas grabadas de un instrumento, de grave a aguda.
pub type Voice = Vec<Sound>;

pub struct Sounds {
    list: List,
    /// Lo que sigue a la lista.
    recordings: Vec<u8>,
}

/// Lo que se saltea de las cuerdas: el arco tarda en agarrar.
const BOWED: f64 = 0.3;
/// Lugar para mirar hacia atrás desde la primera muestra.
pub const PAD: usize = TAPS / 2;

impl Sounds {
    pub fn open(mut package: Vec<u8>) -> Result<Self, Broken> {
        let length = package.get(4..8).ok_or(Broken)?.try_into().map_err(|_| Broken)?;
        let start = 8 + u32::from_le_bytes(length) as usize;
        if &package[..4] != b"WFI1" || start > package.len() {
            return Err(Broken);
        }
        let list = serde_json::from_slice(&package[8..start]).map_err(|_| Broken)?;
        package.drain(..start);
        Ok(Self { list, recordings: package })
    }

    pub fn names(&self) -> impl Iterator<Item = &str> {
        self.list.voices.keys().map(String::as_str)
    }

    /// Descomprime las notas de un instrumento.
    pub fn voice(&self, name: &str) -> Result<Voice, Broken> {
        let recorded = self.list.voices.get(name).ok_or(Broken)?;
        recorded.iter().map(|one| self.sound(one, name)).collect()
    }

    fn sound(&self, recorded: &Recorded, name: &str) -> Result<Sound, Broken> {
        let bowed = name == "strings";
        let mut sides =
            recorded.sides.iter().map(|side| self.decode(side)).collect::<Result<Vec<_>, _>>()?;
        let rate = f64::from(recorded.sides.first().ok_or(Broken)?.rate);
        let start = if bowed { (BOWED * rate) as usize } else { silence(&sides, rate) };
        for side in &mut sides {
            side.drain(..start.min(side.len()));
        }
        let shortest = sides.iter().map(Vec::len).min().unwrap_or(0);
        let looped = recorded.looped.map(|(from, to)| {
            let to = to.saturating_sub(start).min(shortest);
            from.saturating_sub(start).min(to)..to
        });
        let looped = looped.filter(|range| range.len() > 64);
        let lead = if bowed { 0 } else { attack(&sides, rate) };
        let heard = match &looped {
            // Lo que se sostiene se mide sosteniéndolo. Lo demás, en el golpe.
            Some(range) if bowed || name == "organ" => loudness(&sides, rate, range.clone()),
            _ => loudness(&sides, rate, lead..lead + (0.4 * rate) as usize),
        };
        for side in &mut sides {
            match &looped {
                // Después del final viene otra vez el principio, para poder leer a través de la unión.
                Some(range) => {
                    side.truncate(range.end);
                    side.extend_from_within(range.start..range.start + TAPS);
                }
                None => {
                    fade(side);
                    side.extend([0.0; TAPS]);
                }
            }
            side.splice(..0, [0.0; PAD]);
        }
        Ok(Sound {
            note: f64::from(recorded.note) - recorded.cents / 100.0,
            rate,
            looped: looped.map(|range| range.start + PAD..range.end + PAD),
            lead,
            gain: if heard > 0.0 { 0.1 / heard } else { 0.0 },
            sides,
        })
    }

    fn decode(&self, side: &Side) -> Result<Vec<f32>, Broken> {
        let &(at, bytes) = self.list.heads.get(side.head).ok_or(Broken)?;
        let head = self.recordings.get(at..at + bytes).ok_or(Broken)?;
        let mut data = self.recordings.get(side.at..side.at + side.bytes).ok_or(Broken)?;
        let mut parameters = AudioCodecParameters::new();
        parameters.for_codec(CODEC_ID_VORBIS).with_extra_data(head.into());
        let options = AudioDecoderOptions::default();
        let mut decoder = VorbisDecoder::try_new(&parameters, &options).map_err(|_| Broken)?;
        let mut samples = Vec::with_capacity(side.frames + 4096);
        let mut piece: Vec<f32> = Vec::new();
        while let Some((length, rest)) = data.split_first_chunk::<2>() {
            let length = usize::from(u16::from_le_bytes(*length));
            let packet = rest.get(..length).ok_or(Broken)?;
            data = &rest[length..];
            let packet = Packet::new(0, Timestamp::ZERO, Duration::ZERO, packet);
            let sound = decoder.decode(&packet).map_err(|_| Broken)?;
            piece.clear();
            sound.copy_to_vec_interleaved(&mut piece);
            samples.extend_from_slice(&piece);
        }
        if samples.len() < side.frames {
            return Err(Broken);
        }
        samples.truncate(side.frames);
        Ok(samples)
    }
}

fn loudest(sides: &[Vec<f32>]) -> f32 {
    sides.iter().flatten().fold(0.0, |peak, sample| sample.abs().max(peak))
}

/// Las grabaciones están recortadas para que ocupen menos: que terminen de apagarse solas.
fn fade(side: &mut [f32]) {
    let length = side.len() / 4;
    let from = side.len() - length;
    for (at, sample) in side[from..].iter_mut().enumerate() {
        let part = std::f32::consts::PI * at as f32 / length as f32;
        *sample *= 0.5 + 0.5 * part.cos();
    }
}

/// Cuánto hay antes de que empiece a sonar, dejando un milisegundo.
fn silence(sides: &[Vec<f32>], rate: f64) -> usize {
    let floor = 0.01 * loudest(sides);
    let first = sides.iter().filter_map(|side| side.iter().position(|sample| sample.abs() > floor));
    first.min().unwrap_or(0).saturating_sub((0.001 * rate) as usize)
}

/// Cuándo llega a la mitad de su golpe. Se busca solo al principio: algunas crecen después.
fn attack(sides: &[Vec<f32>], rate: f64) -> usize {
    let early: Vec<&[f32]> =
        sides.iter().map(|side| &side[..side.len().min((0.06 * rate) as usize)]).collect();
    let peak = early.iter().flat_map(|side| side.iter()).fold(0.0_f32, |max, s| max.max(s.abs()));
    let first = early.iter().filter_map(|side| side.iter().position(|s| s.abs() > 0.5 * peak));
    first.min().unwrap_or(0)
}
