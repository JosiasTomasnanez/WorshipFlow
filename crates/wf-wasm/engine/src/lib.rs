//! El motor visto desde el hilo de audio del navegador.
//!
//! Son funciones sueltas que solo pasan números: ahí adentro no hay nada más, ni siquiera cómo
//! leer un texto. Del otro lado está `apps/web/src/audio/worklet.ts`, y los dos se cambian juntos.

use std::cell::RefCell;

use wf_engine::{
    Beat, Engine, Feed, Marking, Pace, Phase, Rest, Role, Route, Section, Song, Sound, Speech,
    Telling, When,
};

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
/// Izquierda y derecha: lo que muestra el medidor de cada pista.
const SIDES: usize = 2;
/// Lo que genera el motor, además de las pistas: el click y la voz.
const OWN: usize = 2;
const NONE: i32 = -1;
/// Cuántos números lleva cada sección en [`marks`].
const SECTION_WORDS: usize = 11;
/// Cómo se anuncia una parte, si no va como las demás.
const TELLINGS: [Option<Telling>; 4] =
    [None, Some(Telling::Count), Some(Telling::Name), Some(Telling::Nothing)];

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
    static WORDS: RefCell<Vec<Vec<f32>>> = const { RefCell::new(Vec::new()) };
    static ENDS: RefCell<Vec<usize>> = const { RefCell::new(Vec::new()) };
    static SHADES: RefCell<Vec<f32>> = const { RefCell::new(Vec::new()) };
    static PLAYER: RefCell<Option<Player>> = const { RefCell::new(None) };
}

fn with<T: Default>(action: impl FnOnce(&mut Player) -> T) -> T {
    PLAYER.with_borrow_mut(|player| player.as_mut().map(action).unwrap_or_default())
}

/// Reserva lugar para escribir las marcas de la canción antes de llamar a [`load`]: primero los
/// golpes (el cuadro por dos, más uno si es el primero del compás) y después, de a once números, cada
/// sección: dónde empieza, cuánto se adelanta, adónde vuelve al repetirse, desde dónde, los avisos sumados
/// (uno si se repite sola, dos si va sin click, cuatro si después no viene lo mismo que en la grabación, ocho si
/// es lo que queda sonando después de la última, y dieciséis por el lugar en [`TELLINGS`]), con qué palabra se la
/// anuncia, qué fila de [`shades`] le toca, en qué cuadro de la grabación empieza (el número más chico de todos, si no
/// está grabada), cuántos cuadros después pasa a oírse así, cuánto tarda, y con qué palabra se dice su indicación. En
/// los demás, un número negativo es que no hay.
#[no_mangle]
pub extern "C" fn marks(count: u32) -> *mut i32 {
    MARKS.with_borrow_mut(|marks| {
        *marks = vec![0; count as usize];
        marks.as_mut_ptr()
    })
}

/// Reserva lugar para escribir las filas con cuánto se oye cada pista, antes de llamar a [`load`]. Sin esto,
/// en todas las partes se oye igual.
#[no_mangle]
pub extern "C" fn shades(count: u32) -> *mut f32 {
    SHADES.with_borrow_mut(|shades| {
        *shades = vec![1.0; count as usize];
        shades.as_mut_ptr()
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
            .chunks_exact(SECTION_WORDS)
            .map(|section| Section {
                start: section[0].into(),
                early: section[1].into(),
                again: section[2].into(),
                until: section[3].into(),
                hold: section[4] & 1 != 0,
                quiet: section[4] & 2 != 0,
                flows: section[4] & 4 == 0,
                tail: section[4] & 8 != 0,
                name: usize::try_from(section[5]).ok(),
                hint: usize::try_from(section[10]).ok(),
                tell: TELLINGS[(section[4] >> 4 & 3) as usize],
                shade: usize::try_from(section[6]).ok(),
                late: section[8].into(),
                over: section[9].into(),
                from: Some(section[7]).filter(|from| *from != i32::MIN).map(i64::from),
            })
            .collect(),
    };
    let (stems, outputs) = (stems as usize, (outputs as usize).max(1));
    let mut engine = Engine::new(sample_rate, outputs, song);
    let shades = SHADES.take();
    if !shades.is_empty() {
        engine.set_shades(shades);
    }
    PLAYER.set(Some(Player {
        engine,
        shared: Shared { stems },
        outputs,
        out: vec![0.0; outputs * max_frames as usize],
        status: [0; STATUS_WORDS],
        levels: vec![0.0; (stems + OWN) * SIDES + outputs],
    }));
}

/// Reserva lugar para escribir otra palabra de la voz que anuncia las partes. Los números van primero. `ends` es el
/// número con el que termina un nombre, o cero.
#[no_mangle]
pub extern "C" fn word(length: u32, ends: u32) -> *mut f32 {
    ENDS.with_borrow_mut(|all| all.push(ends as usize));
    WORDS.with_borrow_mut(|words| {
        words.push(vec![0.0; length as usize]);
        words.last_mut().map_or(std::ptr::null_mut(), |word| word.as_mut_ptr())
    })
}

/// Le da al motor las palabras que se fueron escribiendo. Va después de [`load`] y antes de tocar. Las primeras
/// `numbers` son para contar, y en cada una hay `lead` cuadros antes de lo que tiene que caer en el golpe.
#[no_mangle]
pub extern "C" fn set_speech(numbers: u32, lead: u32) {
    let (words, numbers, lead) = (WORDS.take(), numbers as usize, i64::from(lead));
    let ends = ENDS.take();
    with(|player| player.engine.set_speech(Speech { words, numbers, ends, lead }));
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

/// Niveles para los medidores: los dos lados de cada pista, los del click, los de la voz y cada canal de salida.
#[no_mangle]
pub extern "C" fn levels() -> *const f32 {
    PLAYER.with_borrow_mut(|player| {
        let Some(player) = player else { return std::ptr::null() };
        let stems = player.shared.stems;
        let (strips, outputs) = player.levels.split_at_mut((stems + OWN) * SIDES);
        for (index, level) in strips.iter_mut().enumerate() {
            let (stem, side) = (index / SIDES, index % SIDES);
            *level = match stem.checked_sub(stems) {
                None => player.engine.stem_level(stem, side),
                Some(0) => player.engine.click_level(side),
                Some(_) => player.engine.voice_level(side),
            };
        }
        for (output, level) in outputs.iter_mut().enumerate() {
            *level = player.engine.output_level(output);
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

/// La banda, si está baja, vuelve justo cuando empieza otra parte.
#[no_mangle]
pub extern "C" fn return_band() {
    with(|player| player.engine.return_band());
}

/// Si la voz cuenta al anunciar una parte, además de nombrarla. Vale para las que no dicen otra cosa.
#[no_mangle]
pub extern "C" fn set_counting(on: u32) {
    let telling = if on == 0 { Telling::Name } else { Telling::Count };
    with(|player| player.engine.set_telling(telling));
}

/// Al entrar contando por el medio de la canción, la banda sube de a poco durante el último compás de la cuenta.
#[no_mangle]
pub extern "C" fn set_swell(on: u32) {
    with(|player| player.engine.set_swell(on != 0));
}

/// Hace caso a lo que cambia en cada parte, o deja todo como en la mezcla.
#[no_mangle]
pub extern "C" fn follow_shades(on: u32) {
    with(|player| player.engine.follow_shades(on != 0));
}

/// `role` es el lugar en [`Role::ALL`].
#[no_mangle]
pub extern "C" fn set_role(stem: u32, role: u32) {
    let role = Role::ALL.get(role as usize).copied().unwrap_or_default();
    with(|player| player.engine.set_role(stem as usize, role));
}

/// El volumen general de la banda, y el del click con las voces que orientan.
#[no_mangle]
pub extern "C" fn set_master(room: f32, ears: f32) {
    with(|player| player.engine.set_master(safe(room), safe(ears)));
}

#[no_mangle]
pub extern "C" fn set_stem(stem: u32, gain: f32, left: u32, right: u32) {
    with(|player| player.engine.set_stem(stem as usize, safe(gain), route(left, right)));
}

#[no_mangle]
pub extern "C" fn set_click(gain: f32, left: u32, right: u32) {
    with(|player| player.engine.set_click(safe(gain), route(left, right)));
}

#[no_mangle]
pub extern "C" fn set_voice(gain: f32, left: u32, right: u32) {
    with(|player| player.engine.set_voice(safe(gain), route(left, right)));
}

/// `sound` es el lugar en [`Sound::ALL`], y `every` y `split`, los de [`Marking`].
#[no_mangle]
pub extern "C" fn set_marking(sound: u32, accent: u32, every: u32, split: u32) {
    let marking = Marking {
        sound: Sound::ALL.get(sound as usize).copied().unwrap_or_default(),
        accent: accent != 0,
        every: every.clamp(1, 16),
        split: split.clamp(1, 8),
    };
    with(|player| player.engine.set_marking(marking));
}

/// Dónde escribir los `length` cuadros de un golpe del click propio: el primero del compás, o los demás. Nulo si es
/// más largo de lo que entra. Con cero, ese sonido deja de estar.
#[no_mangle]
pub extern "C" fn own_click(first: u32, length: u32) -> *mut f32 {
    PLAYER.with_borrow_mut(|player| {
        let place =
            player.as_mut().and_then(|player| player.engine.own_click(first != 0, length as usize));
        place.map_or(std::ptr::null_mut(), <[f32]>::as_mut_ptr)
    })
}

/// El código de tiempo para las luces, por el canal `channel`. Con un número negativo no va por ninguno. `pace` es el
/// lugar en [`Pace::ALL`], y `hour` la hora a la que empieza la canción.
#[no_mangle]
pub extern "C" fn set_timecode(channel: i32, pace: u32, gain: f32, hour: u32) {
    let pace = Pace::ALL.get(pace as usize).copied().unwrap_or_default();
    let channel = usize::try_from(channel).ok();
    with(|player| player.engine.set_timecode(channel, pace, safe(gain), i64::from(hour.min(23))));
}

/// Con todo parado, un compás de click para oír cómo quedó.
#[no_mangle]
pub extern "C" fn try_click() {
    with(|player| player.engine.try_click());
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
