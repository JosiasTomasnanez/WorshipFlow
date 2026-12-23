//! El motor visto desde el hilo de audio del navegador.
//!
//! Son funciones sueltas que solo pasan números: ahí adentro no hay nada más, ni siquiera cómo
//! leer un texto. Del otro lado está `apps/web/src/audio/worklet.ts`, y los dos se cambian juntos.

use std::cell::RefCell;

use wf_engine::{Beat, Engine, Feed, Phase, Rest, Route, Section, Song, When};

#[link(wasm_import_module = "feed")]
extern "C" {
    fn request(deck: u32, generation: u32, origin: i32);
    fn filled(deck: u32, generation: u32) -> u32;
    fn read(deck: u32, from: u32, frames: u32, out: *mut f32);
    fn consumed(deck: u32, frames: u32);
}

/// La memoria compartida, a la que solo llega el lado de JavaScript.
struct Shared {
    stems: usize,
}

impl Feed for Shared {
    fn request(&mut self, deck: usize, generation: u32, origin: i64) {
        unsafe { request(deck as u32, generation, origin as i32) }
    }

    fn filled(&self, deck: usize, generation: u32) -> u64 {
        u64::from(unsafe { filled(deck as u32, generation) })
    }

    fn read(&mut self, deck: usize, from: u64, out: &mut [f32]) {
        let frames = (out.len() / 2).checked_div(self.stems).unwrap_or(0);
        unsafe { read(deck as u32, from as u32, frames as u32, out.as_mut_ptr()) }
    }

    fn consumed(&mut self, deck: usize, frames: u64) {
        unsafe { consumed(deck as u32, frames as u32) }
    }
}

/// Lugares de [`Player::status`], en el mismo orden que en `protocol.ts`.
const STATUS_WORDS: usize = 12;
const NONE: i32 = -1;

struct Player {
    engine: Engine,
    shared: Shared,
    outputs: usize,
    out: Vec<f32>,
    status: [i32; STATUS_WORDS],
    levels: Vec<f32>,
}

thread_local! {
    static MARKS: RefCell<Vec<i32>> = const { RefCell::new(Vec::new()) };
    static PLAYER: RefCell<Option<Player>> = const { RefCell::new(None) };
}

fn with<T: Default>(action: impl FnOnce(&mut Player) -> T) -> T {
    PLAYER.with_borrow_mut(|player| player.as_mut().map(action).unwrap_or_default())
}

/// Reserva lugar para escribir las marcas de la canción antes de llamar a [`load`]: primero los
/// golpes (el cuadro por dos, más uno si es el primero del compás) y después, de a pares, dónde
/// empieza cada sección y cuánto se adelanta.
#[no_mangle]
pub extern "C" fn marks(count: u32) -> *mut i32 {
    MARKS.with_borrow_mut(|marks| {
        *marks = vec![0; count as usize];
        marks.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn load(
    sample_rate: u32,
    outputs: u32,
    max_frames: u32,
    stems: u32,
    length: i32,
    beats: u32,
) {
    let marks = MARKS.take();
    let (beats, sections) = marks.split_at((beats as usize).min(marks.len()));
    let song = Song {
        stems: stems as usize,
        length: i64::from(length),
        beats: beats
            .iter()
            .map(|mark| Beat { frame: i64::from(mark >> 1), downbeat: mark & 1 == 1 })
            .collect(),
        sections: sections
            .chunks_exact(2)
            .map(|section| Section { start: section[0].into(), early: section[1].into() })
            .collect(),
    };
    let (stems, outputs) = (stems as usize, (outputs as usize).max(1));
    PLAYER.set(Some(Player {
        engine: Engine::new(sample_rate, outputs, song),
        shared: Shared { stems },
        outputs,
        out: vec![0.0; outputs * max_frames as usize],
        status: [0; STATUS_WORDS],
        levels: vec![0.0; stems + 1 + outputs],
    }));
}

/// Genera lo que sigue y devuelve dónde quedó: un tramo por canal de salida, uno tras otro.
#[no_mangle]
pub extern "C" fn process(frames: u32) -> *const f32 {
    PLAYER.with_borrow_mut(|player| {
        let Some(player) = player else { return std::ptr::null() };
        let samples = (player.outputs * frames as usize).min(player.out.len());
        player.engine.process(&mut player.shared, &mut player.out[..samples]);
        player.out.as_ptr()
    })
}

#[no_mangle]
pub extern "C" fn status() -> *const i32 {
    PLAYER.with_borrow_mut(|player| {
        let Some(player) = player else { return std::ptr::null() };
        let status = player.engine.status();
        player.status = [
            match status.phase {
                Phase::Stopped => 0,
                Phase::CountIn => 1,
                Phase::Playing => 2,
            },
            status.position as i32,
            i32::from(status.ready),
            status.pending.map_or(NONE, |pending| pending.target as i32),
            status.pending.and_then(|pending| pending.lead).map_or(NONE, |lead| lead as i32),
            status.pending.map_or(0, |pending| i32::from(pending.looped)),
            status.looping.map_or(NONE, |section| section as i32),
            i32::from(status.ending),
            status.dropouts as i32,
            i32::from(status.lowered),
            status.entry as i32,
            status.queued.map_or(NONE, |target| target as i32),
        ];
        player.status.as_ptr()
    })
}

/// Niveles para los medidores: cada pista, el click y cada canal de salida.
#[no_mangle]
pub extern "C" fn levels() -> *const f32 {
    PLAYER.with_borrow_mut(|player| {
        let Some(player) = player else { return std::ptr::null() };
        let stems = player.shared.stems;
        for (index, level) in player.levels.iter_mut().enumerate() {
            *level = match index.checked_sub(stems) {
                None => player.engine.stem_level(index),
                Some(0) => player.engine.click_level(),
                Some(output) => player.engine.output_level(output - 1),
            };
        }
        player.levels.as_ptr()
    })
}

#[no_mangle]
pub extern "C" fn play() {
    with(|player| player.engine.play(0));
}

#[no_mangle]
pub extern "C" fn enter(target: i32, count_in: u32, keep: u32) {
    with(|player| player.engine.enter(i64::from(target), count_in, keep != 0));
}

#[no_mangle]
pub extern "C" fn keep_going() {
    with(|player| player.engine.keep_going());
}

#[no_mangle]
pub extern "C" fn stop(fade: u32, rewind: u32) {
    let rest = if rewind == 0 { Rest::Here } else { Rest::Start };
    with(|player| player.engine.stop(fade, rest));
}

#[no_mangle]
pub extern "C" fn jump(target: i32, when: u32) {
    let when = match when {
        0 => When::Now,
        1 => When::Beat,
        2 => When::Bar,
        _ => When::SectionEnd,
    };
    with(|player| player.engine.jump(i64::from(target), when));
}

#[no_mangle]
pub extern "C" fn cancel_jump() {
    with(|player| player.engine.cancel_jump());
}

/// Con un número negativo deja de repetir.
#[no_mangle]
pub extern "C" fn set_loop(section: i32) {
    with(|player| player.engine.set_loop(usize::try_from(section).ok()));
}

#[no_mangle]
pub extern "C" fn lower_band(lowered: u32, fade: u32) {
    with(|player| player.engine.lower_band(lowered != 0, fade));
}

#[no_mangle]
pub extern "C" fn set_guide(stem: u32, guide: u32) {
    with(|player| player.engine.set_guide(stem as usize, guide != 0));
}

#[no_mangle]
pub extern "C" fn set_master(gain: f32) {
    with(|player| player.engine.set_master(safe(gain)));
}

#[no_mangle]
pub extern "C" fn set_stem(stem: u32, gain: f32, left: u32, right: u32) {
    with(|player| player.engine.set_stem(stem as usize, safe(gain), route(left, right)));
}

#[no_mangle]
pub extern "C" fn set_click(gain: f32, left: u32, right: u32) {
    with(|player| player.engine.set_click(safe(gain), route(left, right)));
}

fn route(left: u32, right: u32) -> Route {
    Route { left: left.min(255) as u8, right: right.min(255) as u8 }
}

/// Un volumen inválido dejaría la pista muda hasta volver a tocar la perilla.
fn safe(gain: f32) -> f32 {
    if gain.is_finite() {
        gain.clamp(0.0, 8.0)
    } else {
        0.0
    }
}
