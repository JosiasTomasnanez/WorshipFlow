//! Cargar una canción nueva, separarla si vino entera, rehacerla en otro tono o a otro tempo, y tocarla a partir de
//! sus acordes.
//!
//! Los pedidos y las respuestas van como JSON, porque son pocos y con muchos datos distintos. El audio
//! va aparte, en listas de números.

use std::cell::RefCell;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use wf_band::score::Score;
use wf_band::sounds::{Broken, Sounds};
use wf_band::{play, Track, SAMPLE_RATE};
use wf_decode::{DecodeError, Source, StemReader};
use wf_encode::FlacWriter;
use wf_intake::{keep, names, piece, small, Outline, FOR_GUIDES, FOR_MUSIC};
use wf_listen::{Guide, Key, Pulse};
use wf_medley::Piece;
use wf_split::Net;
use wf_stretch::{change, Cut, Has, Manner};
use wf_words::Words;

use crate::File;

#[link(wasm_import_module = "intake")]
extern "C" {
    /// Cuánto va del pedido que se está haciendo, de 0 a 1.
    fn progress(part: f32);
}

const LISTS: usize = 4;

thread_local! {
    static MAIL: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    /// La red que separa canciones, ya leída.
    static NET: RefCell<Option<Net>> = const { RefCell::new(None) };
    /// Audio y dibujos que van y vienen. Cada pedido dice qué hay en cada una.
    static LISTS_OF_NUMBERS: RefCell<[Vec<f32>; LISTS]> = const { RefCell::new([const { Vec::new() }; LISTS]) };
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum Request {
    /// Reconoce cada pista por el nombre de su archivo.
    Families { files: Vec<String>, song: Option<String> },
    /// Mira qué es el archivo 0, sin leerlo entero.
    Probe,
    /// Lee entero el archivo 0 y lo guarda en el 1. Deja su dibujo en la lista 0 y su versión chica en
    /// la 1.
    Keep { rate: u32, guides: bool },
    /// Vuelve a leer un archivo ya guardado, el 0. Deja su versión chica en la lista 1.
    Small { guides: bool },
    /// Un pedacito del archivo 0, en la lista 1.
    Piece { from: u64, frames: usize },
    /// Escucha las versiones chicas: el click en la lista 0, la voz guía en la 1, la banda en la 2 y lo
    /// que da notas en la 3. Las que no estén van vacías. `rate` es la frecuencia de la canción. Con
    /// `together` el click y la voz vienen juntos, en la 0.
    Listen { rate: u32, together: bool },
    /// Qué parte nombra cada cosa que dice la voz guía, que está en la lista 0: de cada una llegan todas las veces,
    /// desde y hasta qué segundo. El archivo 0 es con lo que entiende las palabras.
    Names { rate: u32, said: Vec<Vec<(f64, f64)>> },
    /// Dónde cortar los archivos, que son los que marcan el ritmo, para que vayan a otra velocidad.
    Cuts { files: u32, speed: f64 },
    /// Rehace el archivo 0 en otro tono y a otra velocidad, y lo guarda en el 1.
    Change { semitones: f32, speed: f64, has: Recorded },
    /// Toca una pista con los instrumentos del archivo 0 y la guarda en el 1. Deja su dibujo en la lista 0.
    Band { score: Score, track: Track },
    /// En cuántas miradas se escucha la canción del archivo 0 para separarla, y cuánto ocupa lo que se anota de cada una.
    Looks,
    /// Hace una de esas miradas, con lo que sabe el archivo 1, y la anota en el 2. El 1 hace falta solo la primera vez.
    Hear { which: usize },
    /// Arma las cuatro pistas de la canción del archivo 0 con lo que se anotó en sus `looks` miradas, que están en los
    /// que siguen. Las guarda en los cuatro últimos, y deja sus dibujos en las listas.
    Share { looks: u32 },
    /// Une pedazos de los primeros `files` archivos en una pista, y la guarda en el que sigue. Deja su dibujo en la
    /// lista 0.
    Join { files: u32, rate: u32, frames: u64, pieces: Vec<Joint> },
}

#[derive(Deserialize)]
struct Joint {
    source: usize,
    at: u64,
    from: i64,
    until: u64,
    fades: u64,
    gain: f32,
}

/// Qué hay grabado. El ritmo va con sus cortes: el cuadro nuevo, el de la grabación y el fundido.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Recorded {
    Notes,
    Voices,
    Rhythm(Vec<(u64, u64, u32)>),
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
enum Reply {
    Families(Vec<Option<&'static str>>),
    Probe {
        rate: u32,
        frames: Option<u64>,
    },
    Keep {
        frames: u64,
        damaged: bool,
        peak: f32,
    },
    /// Lo que se pidió quedó en su lista.
    Ready {},
    Listen(Box<Heard>),
    Names(Vec<Option<String>>),
    Looks(Vec<u64>),
    Cuts(Vec<(u64, u64, u32)>),
    Band {
        frames: u64,
        peak: f32,
    },
    Share {
        damaged: bool,
        peaks: Vec<f32>,
    },
    Join {
        damaged: bool,
        peak: f32,
    },
    /// El archivo no sirve, o no se pudo leer o guardar.
    Problem(&'static str),
}

#[derive(Serialize)]
struct Heard {
    click: Option<Pulse>,
    guide: Option<Guide>,
    tempo: Option<Pulse>,
    key: Option<Key>,
}

/// Reserva lugar para escribir un pedido, y devuelve dónde. Con 0, dónde quedó la respuesta.
#[no_mangle]
pub extern "C" fn mail(bytes: u32) -> *mut u8 {
    MAIL.with_borrow_mut(|mail| {
        if bytes > 0 {
            *mail = vec![0; bytes as usize];
        }
        mail.as_mut_ptr()
    })
}

/// Reserva lugar para una lista de números. Con 0, dónde quedó la que se calculó.
#[no_mangle]
pub extern "C" fn list(which: u32, numbers: u32) -> *mut f32 {
    LISTS_OF_NUMBERS.with_borrow_mut(|lists| {
        let list = &mut lists[which as usize % LISTS];
        if numbers > 0 {
            *list = vec![0.0; numbers as usize];
        }
        list.as_mut_ptr()
    })
}

/// Cuántos números hay en una lista.
#[no_mangle]
pub extern "C" fn list_length(which: u32) -> u32 {
    LISTS_OF_NUMBERS.with_borrow(|lists| lists[which as usize % LISTS].len() as u32)
}

/// Hace lo que dice el pedido y deja la respuesta en su lugar. Devuelve cuánto ocupa.
#[no_mangle]
pub extern "C" fn intake() -> u32 {
    let lists = LISTS_OF_NUMBERS.take();
    let reply = match serde_json::from_slice(&MAIL.take()) {
        Ok(request) => answer(request, lists).unwrap_or_else(Reply::Problem),
        Err(_) => Reply::Problem("unknown"),
    };
    let text = serde_json::to_vec(&reply).unwrap_or_default();
    let length = text.len() as u32;
    MAIL.set(text);
    length
}

fn answer(request: Request, lists: [Vec<f32>; LISTS]) -> Result<Reply, &'static str> {
    let smaller = |guides| if guides { FOR_GUIDES } else { FOR_MUSIC };
    let file = || Arc::new(File(0));
    let calculated = |second| LISTS_OF_NUMBERS.with_borrow_mut(|lists| lists[1] = second);
    let mut told = |part| unsafe { progress(part) };
    Ok(match request {
        Request::Families { files, song } => {
            let files: Vec<&str> = files.iter().map(String::as_str).collect();
            Reply::Families(names::families(&files, song.as_deref()))
        }
        Request::Probe => {
            let info = StemReader::open(file()).map_err(reading)?.info();
            Reply::Probe { rate: info.sample_rate, frames: info.frames }
        }
        Request::Keep { rate, guides } => {
            let kept = keep(file(), &mut File(1), rate, smaller(guides), &mut told);
            let kept = kept.map_err(refused)?;
            LISTS_OF_NUMBERS.set([kept.outline, kept.small, Vec::new(), Vec::new()]);
            Reply::Keep { frames: kept.frames, damaged: kept.damaged, peak: kept.peak }
        }
        Request::Small { guides } => {
            calculated(small(file(), smaller(guides)).map_err(reading)?);
            Reply::Ready {}
        }
        Request::Piece { from, frames } => {
            calculated(piece(file(), from, frames).map_err(reading)?);
            Reply::Ready {}
        }
        Request::Listen { rate, together } => {
            let [click, guide, band, harmony] = lists;
            let (slow, fast) = (rate / FOR_MUSIC, rate / FOR_GUIDES);
            let (pulse, said) = if together {
                wf_listen::guides_together(&click, fast)
            } else {
                wf_listen::guides(&click, &guide, fast)
            };
            Reply::Listen(Box::new(Heard {
                click: pulse,
                guide: (together || !guide.is_empty()).then_some(said),
                tempo: (!band.is_empty()).then(|| wf_listen::tempo(&band, slow)),
                key: (!harmony.is_empty()).then(|| wf_listen::key(&harmony, slow)),
            }))
        }
        Request::Names { rate, said } => {
            let words =
                whole(&File(0)).and_then(|file| Words::open(&file).map_err(|_| "damaged"))?;
            let [voice, ..] = lists;
            Reply::Names(words.name(&voice, rate / FOR_GUIDES, &said, &mut told))
        }
        Request::Cuts { files, speed } => {
            let files = (0..files).map(|n| Arc::new(File(n)) as Arc<dyn Source>).collect();
            let cuts = wf_stretch::listen(files, speed, &mut told);
            Reply::Cuts(cuts.iter().map(|cut| (cut.at, cut.from, cut.fade)).collect())
        }
        Request::Change { semitones, speed, has } => {
            let cuts: Vec<Cut> = match &has {
                Recorded::Rhythm(cuts) => {
                    cuts.iter().map(|&(at, from, fade)| Cut { at, from, fade }).collect()
                }
                _ => Vec::new(),
            };
            let has = match has {
                Recorded::Notes => Has::Notes,
                Recorded::Voices => Has::Voices,
                Recorded::Rhythm(_) => Has::Rhythm(&cuts),
            };
            let manner = Manner { semitones, speed };
            change(file(), &mut File(1), manner, has, &mut told).map_err(
                |refused| match refused {
                    wf_stretch::Refused::Read(error) => reading(error),
                    wf_stretch::Refused::Write(_) => "unwritable",
                },
            )?;
            Reply::Ready {}
        }
        Request::Band { score, track } => {
            let (frames, outline, peak) =
                record(&score, track, &mut told).map_err(|Why(why)| why)?;
            LISTS_OF_NUMBERS.set([outline, Vec::new(), Vec::new(), Vec::new()]);
            Reply::Band { frames, peak }
        }
        Request::Looks => Reply::Looks(wf_split::looks(file()).map_err(refused)?),
        Request::Hear { which } => {
            NET.with_borrow_mut(|net| {
                let net = match net {
                    Some(net) => net,
                    None => {
                        let file = whole(&File(1))?;
                        net.insert(Net::open(&file).map_err(|_| "damaged")?)
                    }
                };
                wf_split::hear(file(), net, which, &mut File(2), &mut told).map_err(refused)
            })?;
            Reply::Ready {}
        }
        Request::Share { looks } => {
            let notes: Vec<_> = (1..=looks).map(|n| Arc::new(File(n)) as Arc<dyn Source>).collect();
            let sinks = std::array::from_fn(|n| File(looks + 1 + n as u32));
            let shared = wf_split::share(file(), &notes, sinks, &mut told).map_err(refused)?;
            let peaks = shared.parts.iter().map(|part| part.peak).collect();
            let mut outlines = shared.parts.into_iter().map(|part| part.outline);
            LISTS_OF_NUMBERS.set(std::array::from_fn(|_| outlines.next().unwrap_or_default()));
            Reply::Share { damaged: shared.damaged, peaks }
        }
        Request::Join { files, rate, frames, pieces } => {
            let sources = (0..files).map(|n| Arc::new(File(n)) as Arc<dyn Source>).collect();
            let pieces: Vec<Piece> = pieces
                .iter()
                .map(|&Joint { source, at, from, until, fades, gain }| Piece {
                    source,
                    at,
                    from,
                    until,
                    fades,
                    gain,
                })
                .collect();
            let mut outline = Outline::new(rate);
            let joined =
                wf_medley::join(sources, &pieces, rate, frames, &mut File(files), |heard, done| {
                    outline.hear(heard);
                    told(done);
                })
                .map_err(|_| "unwritable")?;
            let (points, peak) = outline.finish();
            LISTS_OF_NUMBERS.set([points, Vec::new(), Vec::new(), Vec::new()]);
            Reply::Join { damaged: joined.damaged, peak }
        }
    })
}

/// Por qué no se pudo tocar.
struct Why(&'static str);

impl From<Broken> for Why {
    fn from(_: Broken) -> Self {
        Self("damaged")
    }
}

/// Devuelve cuánto dura, su dibujo y lo más fuerte que suena.
fn record(
    score: &Score,
    track: Track,
    progress: &mut dyn FnMut(f32),
) -> Result<(u64, Vec<f32>, f32), Why> {
    let sounds = Sounds::open(whole(&File(0)).map_err(Why)?)?;
    let sheet = score.sheet().map_err(|_| Why("unknown"))?;
    let frames = sheet.frames();
    let sides = if track.is_mono() { 1 } else { 2 };
    let unwritable = |_| Why("unwritable");
    let mut writer =
        FlacWriter::new(File(1), SAMPLE_RATE, sides, 16, frames).map_err(unwritable)?;
    let mut outline = Outline::new(SAMPLE_RATE);
    let mut one = Vec::new();
    play(&sounds, &sheet, track, |piece, done| {
        outline.hear(piece);
        let written = if track.is_mono() {
            one.clear();
            one.extend(piece.iter().step_by(2));
            writer.write(&one)
        } else {
            writer.write(piece)
        };
        progress(done);
        written.map_err(unwritable)
    })?;
    writer.finish().map_err(unwritable)?;
    let (points, peak) = outline.finish();
    Ok((frames, points, peak))
}

/// Un archivo entero, en la memoria.
fn whole(file: &File) -> Result<Vec<u8>, &'static str> {
    let mut all = vec![0; file.len() as usize];
    let mut read = 0;
    while read < all.len() {
        match file.read_at(read as u64, &mut all[read..]) {
            Ok(got) if got > 0 => read += got,
            _ => return Err("unreadable"),
        }
    }
    Ok(all)
}

fn refused(refused: wf_intake::Refused) -> &'static str {
    match refused {
        wf_intake::Refused::Read(error) => reading(error),
        wf_intake::Refused::Write(_) => "unwritable",
    }
}

/// Con los mismos nombres que usa la app.
fn reading(error: DecodeError) -> &'static str {
    match error {
        DecodeError::Unsupported => "unsupported",
        DecodeError::Damaged(_) => "damaged",
        DecodeError::Io(_) => "unreadable",
    }
}
