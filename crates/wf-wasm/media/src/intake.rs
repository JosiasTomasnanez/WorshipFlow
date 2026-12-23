//! Cargar una canción nueva.
//!
//! Los pedidos y las respuestas van como JSON, porque son pocos y con muchos datos distintos. El audio
//! va aparte, en listas de números.

use std::cell::RefCell;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use wf_decode::{DecodeError, StemReader};
use wf_intake::listen::{self, ClickAnalysis, GuideAnalysis, KeyAnalysis, Role};
use wf_intake::{keep, names, Refused};

use crate::File;

#[link(wasm_import_module = "intake")]
extern "C" {
    /// Cuánto va del pedido que se está haciendo, de 0 a 1.
    fn progress(part: f32);
}

thread_local! {
    static MAIL: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    /// El dibujo de una pista y su versión chica al salir; la banda y la armonía al entrar.
    static SOUNDS: RefCell<[Vec<f32>; 2]> = const { RefCell::new([Vec::new(), Vec::new()]) };
}

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum Request {
    /// Reconoce cada pista por el nombre de su archivo.
    Families { files: Vec<String>, song: Option<String> },
    /// Mira qué es el archivo 0, sin leerlo entero.
    Probe,
    /// Lee entero el archivo 0 y lo guarda en el 1.
    Keep { rate: u32, role: Option<OwnRole> },
    /// Busca el tempo en la primera lista de números y el tono en la segunda.
    Listen { rate: u32 },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum OwnRole {
    Click,
    Guide,
    Both,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
enum Reply {
    Families(Vec<Option<&'static str>>),
    Probe {
        rate: u32,
        frames: Option<u64>,
    },
    Keep(Learned),
    Listen {
        tempo: Option<ClickAnalysis>,
        key: Option<KeyAnalysis>,
    },
    /// El archivo no sirve, o no se pudo leer o guardar.
    Problem(&'static str),
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Learned {
    frames: u64,
    damaged: bool,
    peak: f32,
    click: Option<ClickAnalysis>,
    guide: Option<GuideAnalysis>,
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

/// Reserva lugar para una de las dos listas de números. Con 0, dónde quedó la que se calculó.
#[no_mangle]
pub extern "C" fn sound(list: u32, numbers: u32) -> *mut f32 {
    SOUNDS.with_borrow_mut(|sounds| {
        let list = &mut sounds[list as usize % 2];
        if numbers > 0 {
            *list = vec![0.0; numbers as usize];
        }
        list.as_mut_ptr()
    })
}

/// Cuántos números hay en una de las dos listas.
#[no_mangle]
pub extern "C" fn sound_length(list: u32) -> u32 {
    SOUNDS.with_borrow(|sounds| sounds[list as usize % 2].len() as u32)
}

/// Hace lo que dice el pedido y deja la respuesta en su lugar. Devuelve cuánto ocupa.
#[no_mangle]
pub extern "C" fn intake() -> u32 {
    let reply = match serde_json::from_slice(&MAIL.take()) {
        Ok(request) => answer(request),
        Err(_) => Reply::Problem("unknown"),
    };
    let text = serde_json::to_vec(&reply).unwrap_or_default();
    let length = text.len() as u32;
    MAIL.set(text);
    length
}

fn answer(request: Request) -> Reply {
    match request {
        Request::Families { files, song } => {
            let files: Vec<&str> = files.iter().map(String::as_str).collect();
            Reply::Families(names::families(&files, song.as_deref()))
        }
        Request::Probe => match StemReader::open(Arc::new(File(0))) {
            Ok(reader) => {
                let info = reader.info();
                Reply::Probe { rate: info.sample_rate, frames: info.frames }
            }
            Err(error) => Reply::Problem(reading(&error)),
        },
        Request::Keep { rate, role } => save(rate, role),
        Request::Listen { rate } => {
            let [band, harmony] = SOUNDS.take();
            Reply::Listen {
                tempo: (!band.is_empty()).then(|| listen::tempo(&band, rate)),
                key: (!harmony.is_empty()).then(|| listen::key(&harmony, rate)),
            }
        }
    }
}

fn save(rate: u32, role: Option<OwnRole>) -> Reply {
    let role = role.map(|role| match role {
        OwnRole::Click => Role::Click,
        OwnRole::Guide => Role::Guide,
        OwnRole::Both => Role::Both,
    });
    let mut told = |part| unsafe { progress(part) };
    match keep(Arc::new(File(0)), &mut File(1), rate, role.is_some(), &mut told) {
        Ok(mut kept) => {
            let whole = std::mem::take(&mut kept.whole);
            let heard = role.map(|role| listen::closely(&whole, rate, role)).unwrap_or_default();
            SOUNDS.set([kept.outline, kept.small]);
            Reply::Keep(Learned {
                frames: kept.frames,
                damaged: kept.damaged,
                peak: kept.peak,
                click: heard.click,
                guide: heard.guide,
            })
        }
        Err(Refused::Read(error)) => Reply::Problem(reading(&error)),
        Err(Refused::Write(_)) => Reply::Problem("unwritable"),
    }
}

/// Con los mismos nombres que usa la app.
fn reading(error: &DecodeError) -> &'static str {
    match error {
        DecodeError::Unsupported => "unsupported",
        DecodeError::Damaged(_) => "damaged",
        DecodeError::Io(_) => "unreadable",
    }
}
