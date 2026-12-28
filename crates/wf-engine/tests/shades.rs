//! Lo que cambia solo en cada parte: una pista que se calla, baja o sube justo cuando empieza.

mod common;

use common::{song, Rig, BAR, BEAT, FADE, SECTION};
use wf_engine::{Phase, Rest, Route, When};

/// Lo que tarda en cambiar una pista cuando se pasa de largo de una parte a otra.
const SHIFT: i64 = 5 * FADE;
const FULL: f32 = 0.1;

/// Cada pista es siempre igual de fuerte: lo que se oye de cada lado dice cuánto se oye de cada una.
fn steady(stem: usize, _: i64, side: usize) -> f32 {
    if stem == side {
        FULL
    } else {
        0.0
    }
}

/// Cuatro partes de cuatro compases. En la segunda se calla la primera pista, y en la tercera sube la otra.
fn changing(early: i64) -> Rig {
    let mut song = song(2, 16);
    song.sections[1].shade = Some(0);
    song.sections[2].shade = Some(1);
    for section in &mut song.sections {
        section.early = early.min(section.start);
    }
    let mut rig = Rig::new(song, steady);
    rig.engine.set_shades(vec![0.0, 1.0, 1.0, 1.5]);
    rig.engine.set_click(0.0, Route::STEREO);
    rig.blocks(40);
    rig
}

/// Empieza a tocar. Antes del primer cuadro hay silencio, y ese salto es de la prueba.
fn started(early: i64) -> Rig {
    let mut rig = changing(early);
    rig.play();
    rig.until_position(BEAT);
    rig.left.clear();
    rig.right.clear();
    rig
}

/// Avanza hasta un cuadro de la canción, y dice cuánto se oía de cada pista justo ahí.
fn heard_at(rig: &mut Rig, frame: i64) -> [f32; 2] {
    let latency = rig.engine.latency() as i64;
    rig.until_position(frame + latency + 1);
    let behind = (rig.engine.status().position - frame - latency) as usize;
    [&rig.left, &rig.right].map(|side| side[side.len() - behind] / FULL)
}

fn assert_heard(rig: &mut Rig, frame: i64, expected: [f32; 2]) {
    let heard = heard_at(rig, frame);
    let close = heard.iter().zip(expected).all(|(one, other)| (one - other).abs() < 2e-3);
    assert!(close, "en el cuadro {frame} se oye {heard:?} y no {expected:?}");
}

/// Ninguna pista pega un salto en ningún momento.
fn assert_smooth(rig: &Rig) {
    for side in [&rig.left, &rig.right] {
        let worst = side.windows(2).map(|pair| (pair[1] - pair[0]).abs()).fold(0.0, f32::max);
        assert!(worst < FULL * 3.0 / FADE as f32, "salta {worst}");
    }
}

#[test]
fn a_part_changes_from_its_first_frame_to_its_last() {
    let mut rig = started(0);
    for (frame, expected) in [
        (BAR, [1.0, 1.0]),
        (SECTION - SHIFT - 1, [1.0, 1.0]),
        (SECTION, [0.0, 1.0]),
        (2 * SECTION - SHIFT - 1, [0.0, 1.0]),
        (2 * SECTION, [1.0, 1.5]),
        (3 * SECTION - SHIFT - 1, [1.0, 1.5]),
        (3 * SECTION, [1.0, 1.0]),
    ] {
        assert_heard(&mut rig, frame, expected);
    }
    assert_smooth(&rig);
}

#[test]
fn jumping_brings_the_changes_along_forwards_and_backwards() {
    let mut rig = started(0);
    rig.until_position(BAR);
    for (target, before, expected) in [
        (2 * SECTION, [1.0, 1.0], [1.0, 1.5]),
        (SECTION, [1.0, 1.5], [0.0, 1.0]),
        (0, [0.0, 1.0], [1.0, 1.0]),
        (SECTION + BAR, [1.0, 1.0], [0.0, 1.0]),
    ] {
        rig.engine.jump(target, When::Bar);
        let status = rig.engine.status();
        let leaves = status.position + status.pending.unwrap().lead.unwrap();
        assert_heard(&mut rig, leaves - FADE - 1, before);
        // Llegó: desde el primer cuadro ya se oye como en esa parte.
        rig.until(|engine| engine.status().entry == target);
        assert_heard(&mut rig, target, expected);
        assert_heard(&mut rig, target + BEAT, expected);
    }
}

#[test]
fn what_comes_back_is_heard_from_where_it_comes_early() {
    let early = 2 * BEAT;
    let mut rig = started(early);
    // La que se calla en la segunda se oye hasta el compás. En la tercera vuelve, con lo que adelanta.
    for (frame, expected) in [
        (SECTION - early, [1.0, 1.0]),
        (SECTION - SHIFT - 1, [1.0, 1.0]),
        (SECTION, [0.0, 1.0]),
        (2 * SECTION - early - SHIFT - 1, [0.0, 1.0]),
        (2 * SECTION - early, [1.0, 1.5]),
        (2 * SECTION, [1.0, 1.5]),
        (3 * SECTION - SHIFT - 1, [1.0, 1.5]),
        (3 * SECTION, [1.0, 1.0]),
    ] {
        assert_heard(&mut rig, frame, expected);
    }
    assert_smooth(&rig);
}

#[test]
fn going_in_or_coming_back_to_a_changed_part_starts_changed() {
    let mut rig = changing(0);
    rig.engine.jump(SECTION, When::Now);
    rig.blocks(40);
    let before = rig.left.len();
    rig.engine.play(4);
    rig.until_position(SECTION + BAR);
    assert!(rig.left[before..].iter().all(|sample| *sample == 0.0), "se coló al entrar");

    rig.engine.stop(0, Rest::Here);
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    rig.blocks(20);
    rig.engine.enter(SECTION + 2 * BAR, 4, true);
    rig.until_position(SECTION + 2 * BAR + BEAT);
    assert!(rig.left[before..].iter().all(|sample| *sample == 0.0), "se coló al volver");
}

#[test]
fn a_repeated_part_stays_changed() {
    let mut rig = changing(0);
    rig.engine.jump(SECTION, When::Now);
    rig.play();
    rig.engine.set_loop(Some(1));
    let before = rig.left.len();
    for _ in 0..3 {
        rig.until_position(2 * SECTION - BEAT);
        rig.until(|engine| engine.status().position < SECTION + BAR);
    }
    assert!(rig.left[before..].iter().all(|sample| *sample == 0.0));
}

#[test]
fn everything_can_be_heard_as_in_the_mix() {
    let mut rig = started(0);
    assert_heard(&mut rig, SECTION + BAR, [0.0, 1.0]);
    rig.engine.follow_shades(false);
    let now = rig.engine.status().position;
    assert_heard(&mut rig, now + SHIFT + 128, [1.0, 1.0]);
    assert_heard(&mut rig, 2 * SECTION + BAR, [1.0, 1.0]);
    rig.engine.follow_shades(true);
    let now = rig.engine.status().position;
    assert_heard(&mut rig, now + SHIFT + 128, [1.0, 1.5]);
    assert_smooth(&rig);
}

#[test]
fn a_row_that_does_not_exist_changes_nothing() {
    let mut song = song(2, 8);
    song.sections[1].shade = Some(7);
    let mut rig = Rig::new(song, steady);
    rig.engine.set_shades(vec![0.0, 0.0, 0.5]);
    rig.engine.set_click(0.0, Route::STEREO);
    rig.blocks(40);
    rig.play();
    assert_heard(&mut rig, SECTION + BAR, [1.0, 1.0]);
}

/// La segunda parte recién cambia en su segundo compás, y tarda los dos que siguen.
fn gradual() -> Rig {
    let mut song = song(2, 16);
    song.sections[1].shade = Some(0);
    (song.sections[1].late, song.sections[1].over) = (BAR, 2 * BAR);
    let mut rig = Rig::new(song, steady);
    rig.engine.set_shades(vec![0.0, 1.44]);
    rig.engine.set_click(0.0, Route::STEREO);
    rig.blocks(40);
    rig
}

/// Lo que se tiene que oír cuando pasó esa parte del camino.
fn halfway(gone: f32) -> [f32; 2] {
    [(1.0 - gone).powi(2), (1.0 + 0.2 * gone).powi(2)]
}

#[test]
fn a_change_can_come_later_and_little_by_little() {
    let mut rig = gradual();
    rig.play();
    rig.until_position(BEAT);
    rig.left.clear();
    rig.right.clear();
    for (frame, gone) in [
        (SECTION + BEAT, 0.0),
        (SECTION + BAR, 0.0),
        (SECTION + BAR + BAR / 2, 0.25),
        (SECTION + 2 * BAR, 0.5),
        (SECTION + 3 * BAR, 1.0),
        (2 * SECTION - SHIFT - 1, 1.0),
    ] {
        assert_heard(&mut rig, frame, halfway(gone));
    }
    assert_heard(&mut rig, 2 * SECTION, [1.0, 1.0]);
    assert_smooth(&rig);
}

#[test]
fn landing_halfway_goes_on_from_there() {
    let mut rig = gradual();
    rig.play();
    rig.until_position(BAR);
    // Con un salto, hacia adelante y hacia atrás.
    for (target, gone) in [(SECTION + 2 * BAR, 0.5), (SECTION + BAR + BEAT, 0.125), (SECTION, 0.0)]
    {
        rig.engine.jump(target, When::Bar);
        rig.until(|engine| engine.status().entry == target);
        assert_heard(&mut rig, target, halfway(gone));
        let rest = (gone + BEAT as f32 / (2 * BAR) as f32) * f32::from(target > SECTION);
        assert_heard(&mut rig, target + BEAT, halfway(rest));
    }
    // Y al volver a entrar después de una pausa.
    rig.engine.stop(0, Rest::Here);
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    for (target, gone) in [(SECTION + 2 * BAR, 0.5), (SECTION + BAR + BEAT, 0.125)] {
        rig.engine.enter(target, 4, true);
        rig.until_position(target + BEAT);
        assert_heard(&mut rig, target + 2 * BEAT, halfway(gone + 0.25));
        assert_heard(&mut rig, SECTION + 3 * BAR, halfway(1.0));
        rig.engine.stop(0, Rest::Here);
        rig.until(|engine| engine.status().phase == Phase::Stopped);
    }
}

#[test]
fn repeating_a_part_changes_it_again_from_the_start() {
    let mut rig = gradual();
    rig.engine.jump(SECTION, When::Now);
    rig.play();
    rig.engine.set_loop(Some(1));
    for _ in 0..3 {
        assert_heard(&mut rig, SECTION + BEAT, halfway(0.0));
        assert_heard(&mut rig, SECTION + 2 * BAR, halfway(0.5));
        assert_heard(&mut rig, 2 * SECTION - 4 * FADE, halfway(1.0));
        rig.until(|engine| engine.status().position < SECTION + BEAT / 2);
    }
}

#[test]
fn a_jump_that_is_waiting_does_not_hold_back_a_change() {
    let mut rig = gradual();
    rig.play();
    rig.until_position(SECTION + BEAT);
    rig.engine.jump(3 * SECTION, When::SectionEnd);
    assert_heard(&mut rig, SECTION + 2 * BAR, halfway(0.5));
    assert_heard(&mut rig, SECTION + 3 * BAR, halfway(1.0));
    assert_heard(&mut rig, 3 * SECTION + BEAT, [1.0, 1.0]);
}
