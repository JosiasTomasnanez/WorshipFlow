//! El código de tiempo, leído de la salida como lo leería una consola de luces y comparado con lo que suena al lado.

mod common;
#[path = "common/ltc.rs"]
mod ltc;

use common::{frame_number, song, Rig, BAR, BEAT, RATE, SECTION};
use wf_engine::{Pace, Phase, Rest, Role, Route, Song, When};

/// Muestras por cuadro, a 30 por segundo.
const EVERY: i64 = RATE as i64 / 30;

/// La canción suena por la izquierda y el código sale por la derecha.
fn rig(mut song: Song) -> Rig {
    for section in &mut song.sections {
        section.from.get_or_insert(section.start);
    }
    let mut rig = Rig::new(song, frame_number);
    rig.engine.set_click(0.0, Route::LEFT);
    rig.engine.set_stem(0, 1.0, Route { left: 0, right: 9 });
    rig.engine.set_timecode(Some(1), Pace::P30, 0.3, 1);
    rig.blocks(40);
    rig.left.clear();
    rig.right.clear();
    rig
}

/// Cada hora que se dijo, y qué cuadro de la canción se oía cuando empezó. Con un número negativo, ninguno.
fn said(rig: &Rig) -> Vec<(String, i64)> {
    let heard = rig.heard();
    ltc::listen(&rig.right, EVERY as f64).into_iter().map(|(at, time)| (time, heard[at])).collect()
}

/// Lo que hay que decir en ese cuadro de la canción como se grabó.
fn time(frame: i64) -> String {
    let count = (frame + EVERY / 2).div_euclid(EVERY) + 3600 * 30;
    let seconds = count / 30;
    format!("{:02}:{:02}:{:02}:{:02}", seconds / 3600, seconds / 60 % 60, seconds % 60, count % 30)
}

#[test]
fn it_says_what_is_heard_at_that_very_moment() {
    let mut rig = rig(song(1, 16));
    rig.engine.enter(0, 4, false);
    rig.until_position(SECTION);
    rig.engine.jump(3 * SECTION, When::Bar);
    rig.until_position(3 * SECTION + BAR);
    rig.engine.jump(SECTION, When::Beat);
    rig.until_position(SECTION + BEAT);
    rig.engine.stop(0, Rest::Here);
    rig.blocks(20);

    let said = said(&rig);
    // La cuenta es lo que falta para la hora, y así la consola ya la viene siguiendo.
    assert_eq!(said[0].0, "00:59:58:00");
    let start = said.iter().position(|(now, _)| now == "01:00:00:00").unwrap();
    assert_eq!(start, 60);
    let playing: Vec<_> = said[start..].iter().filter(|(_, heard)| *heard >= 0).collect();
    assert!(playing.len() > 300);
    for (now, heard) in playing {
        // Mientras dos partes se cruzan se oyen las dos, y no se sabe cuál es.
        let near = (heard + EVERY / 2).rem_euclid(EVERY) - EVERY / 2;
        assert!(*now == time(*heard) && near.abs() <= 1 || is_mixed(*heard), "{now} en {heard}");
    }
    assert!(rig.right[rig.right.len() - 1000..].iter().all(|sample| *sample == 0.0));
}

/// Lo que se oye no es de ningún cuadro que se haya tocado: son dos sumados.
fn is_mixed(heard: i64) -> bool {
    !(0..SECTION + BAR + 1000).contains(&heard)
        && !(3 * SECTION..3 * SECTION + 2 * BAR).contains(&heard)
}

#[test]
fn in_another_order_it_follows_the_recording() {
    let mut song = song(1, 16);
    for (section, from) in song.sections.iter_mut().zip([2, 0, 0, 3]) {
        section.from = Some(from * SECTION);
    }
    let mut rig = rig(song);
    rig.play();
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    let said = said(&rig);
    let whole = (SECTION / EVERY) as usize;
    for (part, from) in [2, 0, 0, 3].into_iter().enumerate() {
        // El primero de todos empieza justo con la canción, y puede faltar el que quedó por la mitad.
        let middle = &said[part * whole + whole / 2];
        let place = middle.1 - part as i64 * SECTION + from * SECTION;
        assert_eq!(middle.0, time(place), "parte {part}");
    }
    assert!(said.len().abs_diff(4 * whole) < 4, "{} de {}", said.len(), 4 * whole);
}

#[test]
fn a_part_that_is_not_recorded_says_nothing() {
    let mut song = song(1, 12);
    song.sections[0].from = Some(0);
    song.sections[2].from = Some(SECTION);
    let mut rig = Rig::new(song, frame_number);
    rig.engine.set_timecode(Some(1), Pace::P30, 0.3, 1);
    rig.engine.set_click(0.0, Route::LEFT);
    rig.engine.set_stem(0, 1.0, Route { left: 0, right: 9 });
    rig.play();
    rig.until_position(2 * SECTION + BAR);
    let said = said(&rig);
    assert!(said.iter().all(|(_, heard)| !(SECTION..2 * SECTION - EVERY).contains(heard)));
    assert!(said.iter().any(|(now, heard)| *heard > 2 * SECTION && *now == time(heard - SECTION)));
}

#[test]
fn no_volume_touches_it() {
    let mut rig = rig(song(1, 8));
    rig.engine.set_master(0.0, 0.0);
    rig.engine.set_role(0, Role::Band);
    rig.engine.lower_band(true, 0);
    rig.play();
    rig.until_position(BAR);
    // Mientras se va apagando, las luces siguen.
    rig.engine.stop(RATE, Rest::Start);
    rig.blocks(300);
    // Pedirlo otra vez no lo corta.
    rig.engine.set_timecode(Some(1), Pace::P30, 0.3, 1);
    rig.blocks(30);
    let loudest = rig.right[4000..].iter().fold(0.0_f32, |most, sample| most.max(sample.abs()));
    // Un cambio que cae justo entre dos muestras deja una en cero. Dos seguidas ya es que se calló.
    let quiet = rig.right[4000..].windows(2).filter(|two| two == &[0.0, 0.0]).count();
    assert!((loudest - 0.3).abs() < 1e-6 && quiet == 0, "{loudest}, {quiet} en silencio");
}

#[test]
fn without_a_channel_there_is_none() {
    let mut rig = rig(song(1, 8));
    rig.engine.set_timecode(Some(7), Pace::P25, 0.3, 1);
    rig.play();
    rig.until_position(BAR);
    assert!(rig.right.iter().all(|sample| *sample == 0.0));
}
