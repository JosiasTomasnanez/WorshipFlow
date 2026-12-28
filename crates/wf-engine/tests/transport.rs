//! Cada muestra de prueba dice qué cuadro de la canción es. Escuchando la salida se sabe
//! exactamente por dónde pasó el motor.

mod common;

use common::{decode, frame_number, noise, song, Dice, Rig, BAR, BEAT, FADE, RATE, SECTION};
use wf_engine::{Marking, Phase, Rest, Role, Route, Section, Song, Sound, When};

/// Los tramos que sonaron de corrido: primer cuadro y último. Ignora silencios y fundidos.
fn stretches(heard: &[i64]) -> Vec<(i64, i64)> {
    let mut found: Vec<(i64, i64)> = Vec::new();
    for frame in heard.iter().copied().filter(|frame| *frame >= 0) {
        match found.last_mut() {
            Some((_, last)) if frame == *last + 1 => *last = frame,
            _ => found.push((frame, frame)),
        }
    }
    found.retain(|(first, last)| last - first > 3 * FADE);
    found
}

fn silent_click(mut rig: Rig) -> Rig {
    rig.engine.set_click(0.0, Route::STEREO);
    rig.blocks(40);
    rig.left.clear();
    rig.right.clear();
    rig
}

#[test]
fn starts_at_the_very_first_frame_and_stops_at_the_last() {
    let mut rig = silent_click(Rig::new(song(1, 8), frame_number));
    assert!(rig.engine.status().ready);
    rig.play();
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    rig.blocks(2);
    assert_eq!(stretches(&rig.heard()), [(0, 8 * BAR - 1)]);
    let status = rig.engine.status();
    assert_eq!((status.position, status.dropouts), (0, 0));
}

#[test]
fn pressing_start_answers_within_the_fade() {
    let mut rig = silent_click(Rig::new(song(1, 8), frame_number));
    rig.engine.play(0);
    rig.blocks(20);
    let first = rig.heard().iter().position(|frame| *frame >= 0).unwrap();
    assert!(first <= FADE as usize + rig.engine.latency(), "tardó {first} cuadros");
}

#[test]
fn jumps_land_on_the_beat_they_promise() {
    let cases =
        [(When::Bar, 3 * BAR), (When::Beat, 2 * BAR + 2 * BEAT), (When::SectionEnd, SECTION)];
    for (when, leaves_at) in cases {
        let mut rig = silent_click(Rig::new(song(1, 16), frame_number));
        rig.play();
        rig.until_position(2 * BAR + BEAT + 100);
        rig.engine.jump(2 * SECTION, when);
        let pending = rig.engine.status().pending.unwrap();
        assert_eq!(pending.target, 2 * SECTION);
        assert_eq!(rig.engine.status().position + pending.lead.unwrap(), leaves_at);
        rig.until_position(2 * SECTION + BAR);
        rig.blocks(1);

        // El golpe de llegada suena entero: el fundido ocupa los últimos 10 ms de lo anterior.
        let heard = stretches(&rig.heard());
        assert_eq!(heard.len(), 2, "{when:?}: {heard:?}");
        assert_eq!(heard[0], (0, leaves_at - FADE - 1), "{when:?}");
        assert_eq!(heard[1].0, 2 * SECTION, "{when:?}");
        assert_eq!(rig.engine.status().dropouts, 0);
    }
}

#[test]
fn an_immediate_jump_takes_one_fade() {
    let mut rig = silent_click(Rig::new(song(1, 16), frame_number));
    rig.play();
    rig.until_position(100_000);
    let before = rig.engine.status().position;
    rig.engine.jump(SECTION, When::Now);
    rig.until_position(SECTION + 5000);
    rig.blocks(1);
    let heard = stretches(&rig.heard());
    assert_eq!(heard[1].0, SECTION);
    // Un bloque para enterarse y otro para que el lector reaccione.
    assert!(heard[0].1 - before < 3 * 128, "siguió {} cuadros", heard[0].1 - before);
}

#[test]
fn a_repeated_section_keeps_perfect_time() {
    let mut rig = silent_click(Rig::new(song(1, 16), frame_number));
    rig.play();
    rig.until_position(SECTION + BAR);
    rig.engine.set_loop(Some(1));
    let mut passes = 0;
    let mut last = 0;
    rig.until(|engine| {
        let position = engine.status().position;
        passes += usize::from(position < last);
        last = position;
        passes == 5
    });
    assert_eq!(rig.engine.status().pending.map(|pending| pending.looped), Some(true));
    rig.engine.set_loop(None);
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    rig.blocks(1);

    let heard = stretches(&rig.heard());
    assert_eq!(heard.len(), 6);
    assert_eq!(heard[0], (0, 2 * SECTION - FADE - 1));
    assert!(heard[1..5].iter().all(|pass| *pass == (SECTION, 2 * SECTION - FADE - 1)));
    assert_eq!(heard[5], (SECTION, 4 * SECTION - 1));
    // Entre una vuelta y otra pasa exactamente lo que dura la sección.
    let downbeats: Vec<_> = rig
        .heard()
        .iter()
        .enumerate()
        .filter(|(_, frame)| **frame == SECTION)
        .map(|(at, _)| at as i64)
        .collect();
    assert!(downbeats.windows(2).all(|pair| pair[1] - pair[0] == SECTION), "{downbeats:?}");
}

#[test]
fn choosing_another_section_ends_the_repeat() {
    let mut rig = silent_click(Rig::new(song(1, 16), frame_number));
    rig.play();
    rig.engine.set_loop(Some(0));
    rig.until_position(2 * BAR);
    rig.engine.jump(3 * SECTION, When::SectionEnd);
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    let heard = stretches(&rig.heard());
    assert_eq!(heard.iter().map(|part| part.0).collect::<Vec<_>>(), [0, 3 * SECTION]);
}

#[test]
fn a_late_jump_waits_for_the_next_bar_instead_of_cutting() {
    let mut rig = silent_click(Rig::new(song(1, 16), frame_number));
    rig.play();
    // El disco tarda casi un segundo, y el salto se pide justo antes del compás.
    rig.feed.delay = 300;
    rig.until_position(BAR - 2000);
    rig.engine.jump(2 * SECTION, When::Bar);
    rig.until_position(2 * SECTION + 5000);
    rig.blocks(1);
    let heard = stretches(&rig.heard());
    assert_eq!(heard, [(0, 2 * BAR - FADE - 1), (2 * SECTION, heard[1].1)]);
    assert_eq!(rig.engine.status().dropouts, 0);
}

#[test]
fn a_jump_that_misses_the_end_of_the_song_still_happens() {
    let mut rig = silent_click(Rig::new(song(1, 8), frame_number));
    rig.play();
    rig.until_position(8 * BAR - 3000);
    rig.feed.delay = 200;
    rig.engine.jump(0, When::Bar);
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    rig.until_position(BAR);
    assert_eq!(stretches(&rig.heard())[0], (0, 8 * BAR - 1));
    assert_eq!(stretches(&rig.heard())[1].0, 0);
}

#[test]
fn the_last_order_wins() {
    let mut rig = silent_click(Rig::new(song(1, 16), frame_number));
    rig.play();
    rig.until_position(1000);
    rig.engine.jump(SECTION, When::Bar);
    rig.blocks(10);
    rig.engine.jump(3 * SECTION, When::Bar);
    rig.blocks(10);
    rig.engine.jump(2 * SECTION, When::Bar);
    rig.until_position(2 * SECTION);
    // Y se puede cambiar de idea hasta durante el fundido, sin que se rompa nada.
    rig.engine.jump(SECTION, When::Bar);
    rig.until(|engine| engine.status().pending.is_some_and(|p| p.lead < Some(FADE / 2)));
    rig.engine.jump(0, When::Bar);
    rig.until(|engine| engine.status().position < SECTION);
    rig.blocks(20);
    let starts: Vec<_> = stretches(&rig.heard()).iter().map(|part| part.0).collect();
    assert_eq!(starts, [0, 2 * SECTION, SECTION, 0]);
}

#[test]
fn a_cancelled_jump_never_happens() {
    let mut rig = silent_click(Rig::new(song(1, 8), frame_number));
    rig.play();
    rig.until_position(1000);
    rig.engine.jump(SECTION, When::Bar);
    rig.blocks(10);
    rig.engine.cancel_jump();
    assert_eq!(rig.engine.status().pending, None);
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    rig.blocks(1);
    assert_eq!(stretches(&rig.heard()), [(0, 8 * BAR - 1)]);
}

#[test]
fn pausing_resumes_from_the_same_place() {
    let mut rig = silent_click(Rig::new(song(1, 8), frame_number));
    rig.play();
    rig.until_position(100_000);
    rig.engine.stop(0, Rest::Here);
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    let paused = rig.engine.status().position;
    rig.blocks(50);
    assert!(rig.left[rig.left.len() - 128 * 40..].iter().all(|sample| *sample == 0.0));
    rig.play();
    rig.blocks(50);
    // La última muestra del fundido es casi igual a la original: puede contar como una más.
    let resumed = stretches(&rig.heard())[1].0;
    assert!((paused - 1..=paused).contains(&resumed), "volvió en {resumed}, no en {paused}");
}

#[test]
fn a_fade_out_ends_in_silence_and_goes_back_to_the_start() {
    let mut rig = silent_click(Rig::new(song(1, 8), |_, _, _| 0.5));
    rig.play();
    rig.until_position(BAR);
    let from = rig.left.len();
    rig.engine.stop(FADE_OUT, Rest::Start);
    assert!(rig.engine.status().ending);
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    rig.blocks(2);
    let tail = &rig.left[from..];
    assert!(tail.windows(2).all(|pair| (pair[1] - pair[0]).abs() < 0.001));
    assert_eq!(tail[tail.len() - 1], 0.0);
    let half = tail[FADE_OUT as usize / 2];
    assert!((half - 0.25).abs() < 0.01, "a la mitad quedaba {half}");
    assert_eq!(rig.engine.status().position, 0);
}

/// Dos segundos.
const FADE_OUT: u32 = 2 * RATE;

#[test]
fn an_accidental_ending_can_be_undone() {
    let mut rig = silent_click(Rig::new(song(1, 8), |_, _, _| 0.5));
    rig.play();
    rig.until_position(BAR);
    rig.engine.stop(FADE_OUT, Rest::Start);
    rig.blocks(200);
    rig.engine.play(0);
    assert!(!rig.engine.status().ending);
    rig.blocks(100);
    assert_eq!(*rig.left.last().unwrap(), 0.5);
    assert_eq!(rig.engine.status().phase, Phase::Playing);
}

/// La banda a la izquierda y la guía a la derecha: así se sabe qué hace cada una.
fn band_and_guide() -> Rig {
    let mut rig = Rig::new(song(2, 16), frame_number);
    rig.engine.set_stem(0, 1.0, Route::LEFT);
    rig.engine.set_stem(1, 1.0, Route::RIGHT);
    rig.engine.set_role(1, Role::Guide);
    silent_click(rig)
}

#[test]
fn lowering_the_band_leaves_the_guide_and_the_place_untouched() {
    let mut rig = band_and_guide();
    rig.play();
    rig.until_position(BAR);
    rig.engine.lower_band(true, RATE);
    assert!(rig.engine.status().lowered);
    rig.until_position(3 * BAR);
    assert_eq!(rig.heard().last(), Some(&-1), "la banda tendría que estar callada");

    rig.engine.lower_band(false, RATE);
    assert!(!rig.engine.status().lowered);
    rig.until_position(3 * BAR + 2 * i64::from(RATE));
    rig.blocks(1);
    let guide = decode(&rig.right);
    assert_eq!(stretches(&guide).len(), 1, "la guía no se corta nunca");
    assert_eq!(rig.heard().last(), guide.last(), "la banda vuelve en el lugar exacto");
    assert_eq!(rig.engine.status().dropouts, 0);
}

#[test]
fn the_band_fades_evenly_and_can_turn_back_halfway() {
    let mut rig = silent_click(Rig::new(song(1, 16), |_, _, _| 0.8));
    rig.play();
    rig.until_position(BAR);
    let from = rig.left.len();
    rig.engine.lower_band(true, FADE_OUT);
    rig.until_position(BAR + i64::from(FADE_OUT / 2));
    let half = *rig.left.last().unwrap();
    assert!((half - 0.2).abs() < 0.01, "a la mitad se oye {half}");
    rig.engine.lower_band(false, FADE_OUT);
    rig.until_position(BAR + 2 * i64::from(FADE_OUT));
    assert_eq!(*rig.left.last().unwrap(), 0.8);
    assert!(rig.left[from..].windows(2).all(|pair| (pair[1] - pair[0]).abs() < 0.0001));
}

#[test]
fn the_next_song_starts_with_the_band_up() {
    let mut rig = band_and_guide();
    rig.play();
    rig.engine.lower_band(true, 0);
    rig.until_position(BAR);
    rig.engine.stop(0, Rest::Start);
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    assert!(!rig.engine.status().lowered);
    rig.left.clear();
    rig.play();
    rig.until_position(BAR);
    assert_eq!(stretches(&rig.heard())[0].0, 0);
}

#[test]
fn the_master_moves_everything_without_jumps() {
    let mut rig = Rig::new(song(1, 16), |_, _, _| 0.8);
    rig.engine.set_click(0.0, Route::STEREO);
    rig.play();
    rig.until_position(1000);
    rig.engine.set_master(0.25, 0.25);
    let from = rig.left.len();
    rig.blocks(20);
    assert!((rig.left.last().unwrap() - 0.2).abs() < 1e-6);
    assert!(rig.left[from..].windows(2).all(|pair| (pair[1] - pair[0]).abs() < 0.002));
    // También al click, que no pasa por las pistas.
    rig.engine.set_stem(0, 0.0, Route::STEREO);
    rig.engine.set_click(1.0, Route::STEREO);
    rig.until_position(2 * BAR);
    let quiet = loudest(&rig.left[rig.left.len() - BAR as usize..]);
    rig.engine.set_master(1.0, 1.0);
    rig.until_position(3 * BAR + BEAT);
    let loud = loudest(&rig.left[rig.left.len() - BAR as usize..]);
    assert!((quiet / loud - 0.25).abs() < 0.01, "{quiet} contra {loud}");
}

fn loudest(samples: &[f32]) -> f32 {
    samples.iter().fold(0.0, |peak, now| peak.max(now.abs()))
}

#[test]
fn the_click_and_the_guides_can_have_their_own_master() {
    let render = |room: f32, ears: f32| {
        let mut rig = Rig::new(song(2, 16), |_, _, _| 0.4);
        rig.engine.set_stem(0, 1.0, Route::LEFT);
        rig.engine.set_stem(1, 0.5, Route::RIGHT);
        rig.engine.set_role(1, Role::Guide);
        rig.engine.set_click(0.5, Route::RIGHT);
        rig.engine.set_master(room, ears);
        rig.play();
        rig.until_position(2 * BAR);
        let from = rig.left.len() - BAR as usize;
        // El medidor de cada pista muestra lo suyo, sin contar la perilla general.
        assert!((rig.engine.stem_level(0, 0) - 0.4).abs() < 1e-6);
        assert!((rig.engine.stem_level(1, 1) - 0.2).abs() < 1e-6);
        assert_eq!((rig.engine.stem_level(0, 1), rig.engine.stem_level(1, 0)), (0.0, 0.0));
        (rig.left[from..].to_vec(), rig.right[from..].to_vec())
    };
    let (band, ears) = render(1.0, 1.0);
    let (lower, same) = render(0.25, 1.0);
    assert!(band.iter().zip(&lower).all(|(full, low)| (full * 0.25 - low).abs() < 1e-6));
    assert_eq!(ears, same);
    let (same, lower) = render(1.0, 0.5);
    assert_eq!(band, same);
    assert!(ears.iter().zip(&lower).all(|(full, low)| (full * 0.5 - low).abs() < 1e-6));
}

#[test]
fn the_count_in_leads_exactly_to_the_downbeat() {
    let mut rig = Rig::new(song(1, 16), frame_number);
    rig.engine.set_stem(0, 1.0, Route::LEFT);
    rig.engine.set_click(1.0, Route::RIGHT);
    rig.engine.jump(SECTION, When::Now);
    rig.blocks(40);
    rig.left.clear();
    rig.right.clear();
    rig.engine.play(4);
    assert_eq!(rig.engine.status().position, SECTION - BAR);
    rig.until_position(SECTION + BAR);
    rig.blocks(1);

    let latency = rig.engine.latency() as i64;
    let clicks = onsets(&rig.right);
    // Cuatro de cuenta, el compás entero y el primer golpe del que sigue.
    let expected: Vec<_> = (0..9).map(|n| n * BEAT + latency).collect();
    assert_eq!(clicks, expected);
    let start = rig.heard().iter().position(|frame| *frame == SECTION).unwrap() as i64;
    assert_eq!(start, 4 * BEAT + latency);
}

/// Después de apagar la banda se elige por dónde volver, muchas veces antes de que termine de irse.
#[test]
fn entering_over_a_fade_out_still_counts_first() {
    let mut rig = Rig::new(song(1, 16), frame_number);
    rig.engine.set_stem(0, 1.0, Route::LEFT);
    rig.engine.set_click(1.0, Route::RIGHT);
    rig.engine.jump(3 * SECTION, When::Now);
    rig.play();
    rig.until_position(3 * SECTION + BEAT / 2);
    rig.engine.set_loop(Some(3));
    rig.engine.stop(FADE_OUT, Rest::Here);
    rig.blocks(40);
    rig.left.clear();
    rig.right.clear();
    rig.engine.enter(SECTION, 4, false);
    // Con dos dedos a la vez vale el último, y también cuenta.
    rig.engine.jump(2 * SECTION, When::Now);
    rig.until(|engine| engine.status().phase == Phase::CountIn);
    let status = rig.engine.status();
    assert_eq!((status.entry, status.ending, status.looping), (2 * SECTION, false, None));
    rig.until_position(2 * SECTION + BAR);
    rig.blocks(1);

    // Lo que sonaba se calla en un fundido, y ahí mismo empieza la cuenta.
    let count = FADE + rig.engine.latency() as i64;
    let clicks: Vec<_> = (0..9).map(|n| n * BEAT + count).collect();
    assert_eq!(onsets(&rig.right), clicks);
    let start = count + 4 * BEAT;
    assert_eq!(rig.heard()[start as usize], 2 * SECTION);
    let silence = &rig.left[count as usize..(start - FADE) as usize];
    assert!(silence.iter().all(|sample| *sample == 0.0));
}

#[test]
fn entering_from_a_standstill_counts_right_away() {
    let mut rig = Rig::new(song(1, 16), frame_number);
    rig.blocks(40);
    rig.engine.enter(SECTION, 4, false);
    let status = rig.engine.status();
    assert_eq!((status.phase, status.position), (Phase::CountIn, SECTION - BAR));
    // Durante la cuenta no se cuenta de nuevo: solo cambia por dónde se entra.
    rig.blocks(100);
    rig.engine.enter(2 * SECTION, 4, false);
    assert_eq!(rig.engine.status().position, 2 * SECTION - BAR + 100 * 128);
}

/// Un motor que solo hace sonar el click, y cuyo silencio ya pasó.
fn click_only(marking: Marking) -> Rig {
    let mut rig = Rig::new(song(1, 16), |_, _, _| 0.0);
    rig.engine.set_marking(marking);
    rig.blocks(40);
    rig.left.clear();
    rig
}

#[test]
fn every_beat_can_be_split() {
    for split in [2, 3, 4] {
        let mut rig = click_only(Marking { split, ..Marking::default() });
        rig.engine.play(4);
        rig.until_position(2 * BAR);
        rig.blocks(2);
        let latency = rig.engine.latency() as i64;
        let split = i64::from(split);
        // En la cuenta, y también después.
        let expected: Vec<_> = (0..12 * split)
            .map(|n| n / split * BEAT + n % split * BEAT / split + latency)
            .collect();
        assert_eq!(onsets(&rig.left)[..expected.len()], expected);
        // Los del medio van más suaves: lo que se sigue es el golpe.
        let peak = |at: i64| loudest(&rig.left[at as usize..(at + 1000) as usize]);
        assert!(peak(expected[1]) < 0.6 * peak(expected[split as usize]));
    }
}

#[test]
fn the_count_marks_every_beat_even_if_the_song_does_not() {
    let mut rig = click_only(Marking { every: 2, ..Marking::default() });
    rig.engine.play(4);
    rig.until_position(BAR + 1000);
    let latency = rig.engine.latency() as i64;
    let beats = [0, 1, 2, 3, 4, 6, 8].map(|n| n * BEAT + latency);
    assert_eq!(onsets(&rig.left), beats);
}

#[test]
fn the_first_beat_can_sound_like_the_others() {
    let beat = |accent: bool, n: i64| {
        let mut rig = click_only(Marking { accent, ..Marking::default() });
        rig.play();
        rig.until_position(BAR);
        let from = onsets(&rig.left)[n as usize] as usize;
        rig.left[from..from + 2000].to_vec()
    };
    assert_ne!(beat(true, 0), beat(true, 1));
    assert_eq!(beat(false, 0), beat(false, 1));
    assert_eq!(beat(false, 0), beat(true, 1));
}

#[test]
fn changing_the_click_while_playing_keeps_the_pulse() {
    let mut rig = click_only(Marking::default());
    rig.play();
    rig.until_position(BAR + BEAT + 100);
    rig.engine.set_marking(Marking { sound: Sound::Wood, split: 2, ..Marking::default() });
    rig.until_position(2 * BAR + BEAT + 100);
    rig.engine.set_marking(Marking { sound: Sound::Sticks, every: 4, ..Marking::default() });
    rig.until_position(5 * BAR);
    let clicks = onsets(&rig.left);
    let start = clicks[0];
    let halves: Vec<_> = clicks.iter().map(|at| (at - start) * 2 / BEAT).collect();
    let expected =
        [0, 2, 4, 6, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 24, 32].map(|half| half as i64);
    assert_eq!(halves, expected);
    assert!(clicks.iter().all(|at| (at - start) % (BEAT / 2) == 0));
}

#[test]
fn the_click_can_be_tried_without_moving_anything() {
    let mut rig = click_only(Marking { split: 2, ..Marking::default() });
    rig.engine.jump(SECTION, When::Now);
    rig.blocks(40);
    rig.left.clear();
    rig.engine.try_click();
    rig.blocks(3 * BAR as usize / 128);
    let latency = rig.engine.latency() as i64;
    let halves: Vec<_> = (0..8).map(|n| n * BEAT / 2 + latency).collect();
    assert_eq!(onsets(&rig.left), halves);
    let status = rig.engine.status();
    assert_eq!((status.phase, status.position), (Phase::Stopped, SECTION));
    // Empezar a tocar en el medio de la prueba no deja golpes de más.
    rig.left.clear();
    rig.engine.try_click();
    rig.blocks(20);
    rig.engine.play(4);
    rig.until_position(SECTION);
    let clicks = onsets(&rig.left);
    let counted: Vec<_> = clicks[1..9].windows(2).map(|two| two[1] - two[0]).collect();
    assert_eq!(counted, [BEAT / 2; 7]);
    // Sonando no hace nada: ya se la está oyendo.
    rig.left.clear();
    rig.engine.try_click();
    rig.until_position(SECTION + BAR);
    let clicks = onsets(&rig.left);
    // El primero ya venía sonando.
    let playing: Vec<_> = clicks[1..8].windows(2).map(|two| two[1] - two[0]).collect();
    assert_eq!(playing, [BEAT / 2; 6]);
}

/// Dónde empieza cada golpe del click.
fn onsets(samples: &[f32]) -> Vec<i64> {
    let mut found = Vec::new();
    let mut quiet = 1000;
    for (at, sample) in samples.iter().enumerate() {
        if *sample == 0.0 {
            quiet += 1;
        } else {
            if quiet > 500 {
                // El sonido arranca en cero: la primera muestra audible es la segunda.
                found.push(at as i64 - 1);
            }
            quiet = 0;
        }
    }
    found
}

#[test]
fn the_click_follows_the_music_through_jumps() {
    let mut rig = Rig::new(song(1, 16), |_, _, _| 0.0);
    rig.engine.set_click(1.0, Route::RIGHT);
    rig.blocks(40);
    rig.right.clear();
    rig.play();
    for target in [2, 1, 3, 0] {
        let position = rig.engine.status().position;
        rig.engine.jump(target * SECTION, When::Bar);
        rig.until(|engine| engine.status().pending.is_none());
        assert!(position >= 0);
        rig.blocks(300);
    }
    let clicks = onsets(&rig.right);
    assert!(clicks.len() > 12);
    assert!(clicks.windows(2).all(|pair| pair[1] - pair[0] == BEAT), "{clicks:?}");
    assert!(rig.left.iter().all(|sample| *sample == 0.0));
}

/// Dieciséis compases en los que la parte `section` se empieza a oír `beats` golpes antes.
fn eager(section: usize, beats: i64) -> Rig {
    let mut song = song(1, 16);
    song.sections[section].early = beats * BEAT;
    silent_click(Rig::new(song, frame_number))
}

#[test]
fn a_part_that_comes_early_is_not_cut_when_jumping_to_it() {
    // Hacia adelante y hacia atrás.
    for (from, to) in [(0, 2), (3, 1)] {
        let mut rig = eager(to, 2);
        let (from, to) = (from * SECTION, to as i64 * SECTION);
        rig.engine.jump(from, When::Now);
        rig.play();
        rig.until_position(from + BAR);
        rig.engine.jump(to, When::Bar);
        // Lo que se promete es el compás, no el adelanto.
        let status = rig.engine.status();
        assert_eq!(status.position + status.pending.unwrap().lead.unwrap(), from + 2 * BAR);
        rig.until(|engine| engine.status().entry == to);
        assert_eq!(rig.engine.status().phase, Phase::Playing);
        rig.until_position(to + BAR);
        rig.blocks(1);

        let heard = stretches(&rig.heard());
        let leaves_at = from + 2 * BAR - 2 * BEAT;
        assert_eq!(heard.len(), 2, "{heard:?}");
        assert_eq!(heard[0], (from, leaves_at - FADE - 1));
        assert_eq!(heard[1].0, to - 2 * BEAT);
        // El compás llega cuando tenía que llegar.
        let downbeat = rig.heard().iter().position(|frame| *frame == to).unwrap();
        let start = rig.heard().iter().position(|frame| *frame == from).unwrap();
        assert_eq!((downbeat - start) as i64, 2 * BAR);
        assert_eq!(rig.engine.status().dropouts, 0);
    }
}

#[test]
fn a_late_order_enters_on_the_bar_without_the_early_part() {
    // Se pide un golpe antes del final, y la parte se adelanta dos.
    let mut rig = eager(2, 2);
    rig.play();
    rig.until_position(SECTION - BEAT);
    rig.engine.jump(2 * SECTION, When::SectionEnd);
    rig.until_position(2 * SECTION + BAR);
    rig.blocks(1);
    let heard = stretches(&rig.heard());
    assert_eq!(heard, [(0, SECTION - FADE - 1), (2 * SECTION, heard[1].1)]);
}

#[test]
fn an_early_part_that_is_not_ready_does_not_delay_the_jump() {
    let mut rig = eager(2, 2);
    rig.play();
    // Con esta demora no llega al adelanto, pero sí al compás.
    rig.feed.delay = 100;
    rig.until_position(SECTION - 2 * BEAT - 2000);
    rig.engine.jump(2 * SECTION, When::SectionEnd);
    rig.until_position(2 * SECTION + BAR);
    rig.blocks(1);
    let heard = stretches(&rig.heard());
    assert_eq!(heard, [(0, SECTION - FADE - 1), (2 * SECTION, heard[1].1)]);
    assert_eq!(rig.engine.status().dropouts, 0);
}

/// Primero se pide para el final de la parte y después "ya": lo preparado sirve igual.
#[test]
fn hurrying_a_jump_reuses_what_was_ready() {
    let mut rig = eager(2, 2);
    rig.play();
    rig.until_position(1000);
    rig.engine.jump(2 * SECTION, When::SectionEnd);
    rig.until_position(2 * BAR - BEAT);
    // Si pidiera el audio de nuevo no llegaría.
    rig.feed.delay = 1000;
    rig.engine.jump(2 * SECTION, When::Bar);
    rig.until_position(2 * SECTION + BAR);
    rig.blocks(1);
    let heard = stretches(&rig.heard());
    assert_eq!(heard, [(0, 2 * BAR - FADE - 1), (2 * SECTION, heard[1].1)]);
}

#[test]
fn repeating_an_early_part_keeps_perfect_time() {
    let mut rig = eager(1, 1);
    rig.play();
    rig.until_position(SECTION + BAR);
    rig.engine.set_loop(Some(1));
    let mut passes = 0;
    let mut last = 0;
    rig.until(|engine| {
        let position = engine.status().position;
        passes += usize::from(position < last);
        last = position;
        passes == 4
    });
    assert_eq!(rig.engine.status().looping, Some(1));
    rig.engine.set_loop(None);
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    rig.blocks(1);

    let heard = stretches(&rig.heard());
    let pass = (SECTION - BEAT, 2 * SECTION - BEAT - FADE - 1);
    assert_eq!(heard[0], (0, pass.1));
    assert!(heard[1..4].iter().all(|stretch| *stretch == pass), "{heard:?}");
    assert_eq!(heard[4], (SECTION - BEAT, 4 * SECTION - 1));
    let downbeats: Vec<_> =
        (0..).zip(rig.heard()).filter(|(_, frame)| *frame == SECTION).map(|(at, _)| at).collect();
    assert_eq!(downbeats.len(), 5);
    assert!(downbeats.windows(2).all(|pair: &[i64]| pair[1] - pair[0] == SECTION));
}

#[test]
fn an_early_part_sounds_over_the_end_of_the_count() {
    let mut rig = Rig::new(eager(1, 1).engine.song().clone(), frame_number);
    rig.engine.set_stem(0, 1.0, Route::LEFT);
    rig.engine.set_click(1.0, Route::RIGHT);
    rig.engine.jump(SECTION, When::Now);
    rig.blocks(40);
    rig.left.clear();
    rig.right.clear();
    rig.engine.play(4);
    // Se sigue contando hasta el compás, aunque ya suene.
    let mut last = SECTION - BAR;
    while rig.engine.status().phase == Phase::CountIn {
        let status = rig.engine.status();
        assert_eq!((status.entry, status.position), (SECTION, last));
        rig.block();
        last += 128;
    }
    assert!((SECTION..SECTION + 128).contains(&rig.engine.status().position));
    rig.until_position(SECTION + BAR);
    rig.blocks(1);

    let latency = rig.engine.latency() as i64;
    let clicks: Vec<_> = (0..9).map(|n| n * BEAT + latency).collect();
    assert_eq!(onsets(&rig.right), clicks);
    let first = rig.heard().iter().position(|frame| *frame == SECTION - BEAT).unwrap() as i64;
    assert_eq!(first, 3 * BEAT + latency);
}

#[test]
fn starting_without_a_count_brings_the_early_part_along() {
    let mut rig = eager(1, 4);
    rig.engine.jump(SECTION, When::Now);
    rig.blocks(40);
    rig.left.clear();
    rig.play();
    assert_eq!(rig.engine.status().entry, SECTION);
    rig.until_position(SECTION + BAR);
    rig.blocks(1);
    let heard = stretches(&rig.heard());
    // La última muestra de un fundido es casi igual a la original: puede contar como una más.
    let start = heard[0].0 - (SECTION - 4 * BEAT);
    assert!(heard.len() == 1 && (-1..=0).contains(&start), "{heard:?}");
}

#[test]
fn jumping_right_away_skips_the_early_part() {
    let mut rig = eager(1, 4);
    rig.play();
    rig.until_position(BEAT);
    rig.engine.jump(SECTION, When::Now);
    rig.until_position(SECTION + BAR);
    assert_eq!(stretches(&rig.heard())[1].0, SECTION);
}

/// Aunque lo que suena está grabado sobre el final de otra parte, ya se está en la nueva.
#[test]
fn while_the_early_part_sounds_everything_counts_from_the_new_one() {
    let entering = || {
        let mut rig = eager(1, 2);
        rig.engine.jump(3 * SECTION, When::Now);
        rig.play();
        rig.until_position(3 * SECTION + 1000);
        rig.engine.jump(SECTION, When::Bar);
        rig.until(|engine| engine.status().entry == SECTION);
        assert!(rig.engine.status().position < SECTION);
        rig
    };
    let leaves_at = |rig: &Rig| {
        let status = rig.engine.status();
        status.position + status.pending.unwrap().lead.unwrap()
    };
    let mut rig = entering();
    rig.engine.jump(2 * SECTION, When::SectionEnd);
    assert_eq!(leaves_at(&rig), 2 * SECTION);
    rig.engine.jump(2 * SECTION, When::Bar);
    assert_eq!(leaves_at(&rig), SECTION);

    let mut rig = entering();
    rig.engine.set_loop(Some(1));
    rig.blocks(1);
    assert_eq!(leaves_at(&rig), 2 * SECTION);

    let mut rig = entering();
    rig.engine.stop(0, Rest::Here);
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    assert_eq!(rig.engine.status().position, SECTION);
}

#[test]
fn changing_the_entry_over_the_early_part_keeps_the_count() {
    let mut rig = eager(1, 2);
    rig.engine.jump(SECTION, When::Now);
    rig.blocks(40);
    rig.left.clear();
    rig.engine.play(4);
    rig.until(|engine| engine.status().position > SECTION - 2 * BEAT + 5000);
    rig.engine.jump(3 * SECTION, When::Now);
    assert_eq!(rig.engine.status().phase, Phase::CountIn);
    rig.until_position(3 * SECTION + BAR);
    rig.blocks(1);
    // Se mide adentro de cada tramo: la última muestra de un fundido es casi igual a la original.
    let heard = rig.heard();
    let when = |wanted: i64| heard.iter().position(|frame| *frame == wanted).unwrap() as i64;
    let start = rig.engine.latency() as i64;
    assert_eq!(when(SECTION - 2 * BEAT + 1000), start + 2 * BEAT + 1000);
    assert_eq!(when(3 * SECTION + 1000), start + 4 * BEAT + 1000);
}

/// Lo que se oye de una pista pareja al entrar por la segunda parte, y los golpes del click por el otro lado.
fn swelling(song: Song, count: u32) -> Rig {
    let mut rig = Rig::new(song, |_, _, _| 0.5);
    rig.engine.set_stem(0, 1.0, Route::LEFT);
    rig.engine.set_click(1.0, Route::RIGHT);
    rig.engine.set_swell(true);
    rig.engine.jump(SECTION, When::Now);
    rig.blocks(200);
    rig.left.clear();
    rig.right.clear();
    rig.engine.play(count);
    rig
}

#[test]
fn the_band_swells_under_the_last_bar_of_the_count() {
    for count in [4, 8] {
        let mut rig = swelling(song(1, 16), count);
        // Para la pantalla es la cuenta de siempre.
        while rig.engine.status().phase == Phase::CountIn {
            assert_eq!(rig.engine.status().entry, SECTION);
            assert!(!rig.engine.status().lowered);
            rig.block();
        }
        rig.until_position(SECTION + BAR);
        rig.blocks(1);
        let start = rig.engine.latency() + (count as usize - 4) * BEAT as usize;
        let at = |beats: f32| rig.left[start + (beats * BEAT as f32) as usize];
        let silent = start.saturating_sub(FADE as usize);
        assert!(rig.left[..silent].iter().all(|sample| *sample == 0.0));
        // De nada a todo, siempre para arriba, y entera en el uno.
        let levels = [0.0, 0.5, 1.0, 2.0, 3.0, 3.9].map(at);
        assert!(levels[0] < 0.001 && levels.windows(2).all(|two| two[1] > two[0]), "{levels:?}");
        assert!((at(4.05) - 0.5).abs() < 0.01 && (at(7.0) - 0.5).abs() < 1e-4, "{}", at(4.05));
        let clicks = onsets(&rig.right);
        let first = clicks[0];
        assert!((0..=2 * FADE).contains(&(first - rig.engine.latency() as i64)), "{first}");
        let every: Vec<_> = (0..i64::from(count) + 4).map(|n| first + n * BEAT).collect();
        assert_eq!(clicks[..every.len()], every);
    }
}

#[test]
fn every_beat_of_the_swell_is_counted() {
    let mut rig = swelling(song(1, 16), 4);
    rig.engine.set_marking(Marking { every: 4, ..Marking::default() });
    rig.until_position(SECTION + 2 * BAR);
    let clicks = onsets(&rig.right);
    let since: Vec<_> = clicks.iter().map(|at| (at - clicks[0]) / BEAT).collect();
    assert_eq!(since, [0, 1, 2, 3, 4, 8]);
}

#[test]
fn it_enters_as_usual_when_there_is_nothing_to_swell() {
    let silent = |rig: &Rig, beats: i64| {
        let end = rig.engine.latency() + ((beats * BEAT) - 2 * FADE) as usize;
        rig.left[..end].iter().all(|sample| *sample == 0.0)
    };
    // La primera parte no tiene nada antes.
    let mut rig = swelling(song(1, 16), 4);
    rig.engine.stop(0, Rest::Start);
    rig.blocks(200);
    rig.left.clear();
    rig.engine.play(4);
    rig.until_position(BAR);
    assert!(silent(&rig, 4));
    // Lo de antes iba a otro tempo: contar encima confundiría.
    let mut slower = song(1, 16);
    slower.beats.retain(|beat| beat.frame >= SECTION || beat.frame % (2 * BEAT) == 0);
    let mut rig = swelling(slower, 4);
    rig.until_position(SECTION + BAR);
    assert!(silent(&rig, 4));
    // Sin cuenta entra ya, y entera.
    let mut rig = swelling(song(1, 16), 0);
    rig.until_position(SECTION + BAR);
    assert!((rig.left[rig.engine.latency() + 2 * FADE as usize] - 0.5).abs() < 1e-4);
    // La habían dejado baja: sigue baja.
    let mut rig = swelling(song(1, 16), 4);
    rig.until_position(SECTION + BAR);
    rig.engine.lower_band(true, 0);
    rig.blocks(20);
    rig.engine.enter(SECTION, 4, true);
    rig.until_position(SECTION + BAR);
    assert!(rig.engine.status().lowered);
}

#[test]
fn a_swell_that_is_not_ready_does_not_delay_the_entrance() {
    let mut rig = Rig::new(song(1, 16), |_, _, _| 0.5);
    rig.engine.set_click(0.0, Route::STEREO);
    rig.engine.set_swell(true);
    rig.blocks(40);
    rig.left.clear();
    // Se lee, pero tarda medio compás.
    rig.feed.delay = (2 * BEAT / 128) as u32;
    rig.engine.enter(SECTION, 4, false);
    rig.until_position(SECTION + BAR);
    let first = rig.left.iter().position(|sample| *sample != 0.0).unwrap() as i64;
    let late = first - rig.engine.latency() as i64 - 4 * BEAT + FADE;
    assert!((0..FADE).contains(&late), "{late}");
    assert_eq!(rig.engine.status().dropouts, 0);
}

#[test]
fn during_the_swell_it_can_be_stopped_or_sent_somewhere_else() {
    let mut rig = swelling(song(1, 16), 4);
    rig.until(|engine| engine.status().position > SECTION - 2 * BEAT);
    rig.engine.jump(3 * SECTION, When::Now);
    let status = rig.engine.status();
    assert_eq!((status.phase, status.entry), (Phase::CountIn, 3 * SECTION));
    assert!((0..BEAT).contains(&(status.position - 3 * SECTION + 2 * BEAT)));
    rig.until(|engine| engine.status().phase == Phase::Playing);
    let status = rig.engine.status();
    assert!((0..=128).contains(&(status.position - 3 * SECTION)), "{status:?}");

    let mut rig = swelling(song(1, 16), 4);
    rig.until(|engine| engine.status().position > SECTION - 2 * BEAT);
    // Terminar de a poco es para la música: una cuenta se calla ahí.
    rig.engine.stop(FADE_OUT, Rest::Here);
    rig.blocks(10);
    let status = rig.engine.status();
    assert_eq!((status.phase, status.position, status.lowered), (Phase::Stopped, SECTION, false));
}

#[test]
fn what_was_asked_before_the_pause_waits_for_the_swell() {
    let mut rig = silent_click(Rig::new(song(1, 16), frame_number));
    rig.engine.set_swell(true);
    rig.play();
    rig.until_position(BAR + 1000);
    rig.engine.jump(2 * SECTION, When::SectionEnd);
    pause_and_return(&mut rig, BAR, true);
    assert_eq!(rig.engine.status().queued, Some(2 * SECTION));
    rig.until_position(BAR + BEAT);
    assert_eq!(rig.engine.status().pending.map(|next| next.target), Some(2 * SECTION));
}

/// Para las canciones que solo tienen tempo y acordes.
#[test]
fn a_song_without_stems_still_has_a_click() {
    let mut rig = Rig::new(song(0, 8), frame_number);
    rig.blocks(10);
    rig.play();
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    assert_eq!(onsets(&rig.left).len(), 32);
}

#[test]
fn missing_audio_is_silence_but_the_clock_keeps_going() {
    let mut rig = silent_click(Rig::new(song(1, 16), frame_number));
    rig.play();
    rig.until_position(BAR);
    // El lector se cuelga un rato largo.
    rig.feed.speed = 0;
    rig.until(|engine| engine.status().dropouts == 1);
    rig.blocks(100);
    let position = rig.engine.status().position;
    rig.feed.speed = 8192;
    rig.blocks(200);
    assert_eq!(rig.engine.status().dropouts, 1);
    assert_eq!(rig.engine.status().position, position + 200 * 128);
    // Lo que vuelve a sonar está en su lugar: ningún cuadro se atrasó.
    let heard = rig.heard();
    let (first, last) = (heard.iter().position(|f| *f >= 0).unwrap(), heard.len() - 1);
    assert_eq!(heard[last] - heard[first + 1000], (last - first - 1000) as i64);
}

/// Dieciséis pistas, la mitad con la fase invertida: si todas van juntas la suma es cero. Una
/// sola corrida un cuadro ya se oiría.
#[test]
fn every_stem_stays_in_sync_after_hundreds_of_jumps() {
    fn mirrored(stem: usize, frame: i64, side: usize) -> f32 {
        let sign = if stem < 8 { 0.1 } else { -0.1 };
        sign * noise(stem % 8, frame, side)
    }
    let mut rig = silent_click(Rig::new(song(16, 16), mirrored));
    rig.play();
    let mut dice = Dice(99);
    for _ in 0..400 {
        let when = [When::Now, When::Beat, When::Bar][dice.roll(3) as usize];
        rig.engine.jump(i64::from(dice.roll((16 * BAR) as u32)), when);
        rig.feed.delay = dice.roll(40);
        rig.blocks(dice.roll(300) as usize);
        if rig.engine.status().phase == Phase::Stopped {
            rig.play();
        }
    }
    let worst = rig.left.iter().chain(&rig.right).fold(0.0_f32, |m, s| m.max(s.abs()));
    assert!(worst < 1e-6, "residuo de {worst}");
    assert!(rig.engine.stem_level(0, 0) > 0.01, "las pistas estaban calladas");
}

/// Con un tono grave, cualquier corte se nota como un escalón entre dos muestras.
#[test]
fn jumps_do_not_click() {
    fn bass(_: usize, frame: i64, _: usize) -> f32 {
        0.8 * (frame as f32 * 55.0 / RATE as f32 * std::f32::consts::TAU).sin()
    }
    let mut rig = silent_click(Rig::new(song(1, 16), bass));
    rig.play();
    for n in 1..60 {
        rig.engine.jump(n * 123_457 % (16 * BAR), When::Now);
        rig.blocks(60 + n as usize);
        if n % 10 == 0 {
            rig.engine.stop(0, Rest::Here);
            rig.blocks(30);
            rig.play();
        }
    }
    let step = rig.left.windows(2).map(|p| (p[1] - p[0]).abs()).fold(0.0_f32, f32::max);
    // El propio tono se mueve hasta 0,0063 por muestra; el fundido agrega un poco.
    assert!(step < 0.013, "escalón de {step}");
}

#[test]
fn a_song_without_beats_or_sections_can_be_played() {
    let mut plain = song(1, 8);
    plain.beats.clear();
    plain.sections.clear();
    let mut rig = Rig::new(plain, frame_number);
    rig.blocks(20);
    rig.engine.play(4);
    rig.until_position(1000);
    rig.engine.set_loop(Some(0));
    rig.engine.jump(100_000, When::Bar);
    rig.until_position(100_000);
    rig.until(|engine| engine.status().phase == Phase::Stopped);
}

/// Frena, deja que termine de apagarse y vuelve a entrar por el mismo compás.
fn pause_and_return(rig: &mut Rig, bar: i64, keep: bool) {
    rig.engine.stop(0, Rest::Here);
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    rig.blocks(20);
    rig.engine.enter(bar, 4, keep);
}

#[test]
fn a_pause_forgets_nothing() {
    let mut rig = silent_click(Rig::new(song(1, 16), frame_number));
    rig.play();
    rig.engine.set_loop(Some(0));
    rig.until_position(BAR + 1000);
    pause_and_return(&mut rig, BAR, true);
    assert_eq!(rig.engine.status().looping, Some(0));
    rig.until_position(BAR + 1000);
    rig.until(|engine| engine.status().position < BAR);
    // Ahora con un salto pedido: se hace al terminar la parte, aunque se haya frenado en el medio.
    rig.until_position(BAR + 1000);
    rig.engine.jump(2 * SECTION, When::SectionEnd);
    pause_and_return(&mut rig, BAR, true);
    assert_eq!(rig.engine.status().queued, Some(2 * SECTION));
    rig.left.clear();
    rig.until_position(2 * SECTION + BAR);
    let status = rig.engine.status();
    assert_eq!((status.queued, status.looping), (None, None));
    // La última muestra de un fundido es casi igual a la original: puede contar como una más.
    let starts: Vec<_> = stretches(&rig.heard()).iter().map(|part| part.0).collect();
    assert!(starts == [BAR, 2 * SECTION] || starts == [BAR - 1, 2 * SECTION], "{starts:?}");
    // La entrada misma no es un salto pedido.
    rig.engine.enter(BAR, 4, false);
    rig.until(|engine| engine.status().phase == Phase::CountIn);
    pause_and_return(&mut rig, BAR, true);
    assert_eq!(rig.engine.status().queued, None);
}

#[test]
fn starting_over_forgets_what_was_asked_before() {
    let mut rig = band_and_guide();
    rig.play();
    rig.engine.set_loop(Some(0));
    rig.engine.lower_band(true, 0);
    rig.until_position(BAR);
    pause_and_return(&mut rig, BAR, true);
    let status = rig.engine.status();
    assert_eq!((status.lowered, status.looping), (true, Some(0)));
    rig.until_position(BAR + 1000);
    pause_and_return(&mut rig, 0, false);
    let status = rig.engine.status();
    assert_eq!((status.lowered, status.looping), (false, None));
    // Elegir otra parte con todo parado también es empezar de nuevo.
    rig.until_position(1000);
    rig.engine.set_loop(Some(0));
    rig.engine.stop(0, Rest::Here);
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    rig.engine.jump(SECTION, When::Now);
    assert_eq!(rig.engine.status().looping, None);
}

#[test]
fn repeating_asked_while_going_back_in_is_for_after() {
    let mut rig = silent_click(Rig::new(song(1, 16), frame_number));
    rig.play();
    rig.engine.set_loop(Some(0));
    rig.until_position(2 * SECTION - BAR - 5000 - SECTION);
    rig.engine.stop(FADE_OUT, Rest::Here);
    rig.blocks(20);
    // La banda todavía se está apagando. Lo que se repetía antes se olvida; lo de ahora, no.
    rig.engine.enter(SECTION, 4, false);
    rig.engine.set_loop(Some(1));
    rig.until(|engine| engine.status().phase == Phase::CountIn);
    assert_eq!(rig.engine.status().looping, Some(1));
    rig.until_position(2 * SECTION - BAR);
    rig.until(|engine| engine.status().position < SECTION + BAR);
    // Si se cambia por dónde entrar, repetir era para la otra.
    rig.engine.enter(SECTION, 4, false);
    rig.engine.set_loop(Some(1));
    rig.engine.jump(0, When::Now);
    rig.until(|engine| engine.status().phase == Phase::CountIn);
    let status = rig.engine.status();
    assert_eq!((status.entry, status.looping), (0, None));
}

#[test]
fn an_undone_ending_keeps_the_plan() {
    let mut rig = silent_click(Rig::new(song(1, 16), frame_number));
    rig.play();
    rig.engine.set_loop(Some(0));
    rig.until_position(3 * BAR);
    rig.engine.stop(8 * RATE, Rest::Start);
    // La vuelta que tocaba se hace igual, mientras se apaga.
    rig.until(|engine| engine.status().position < BAR);
    rig.engine.jump(2 * SECTION, When::SectionEnd);
    rig.engine.stop(FADE_OUT, Rest::Start);
    rig.blocks(50);
    assert!(rig.engine.keep_going());
    assert_eq!(rig.engine.status().pending.map(|pending| pending.target), Some(2 * SECTION));
    rig.engine.cancel_jump();
    rig.blocks(2);
    // Cancelado el salto, se sigue repitiendo como antes.
    let status = rig.engine.status();
    assert_eq!(status.looping, Some(0));
    assert_eq!(status.pending.map(|pending| pending.looped), Some(true));
}

#[test]
fn too_late_to_undo_an_ending_does_not_start_over() {
    let mut rig = silent_click(Rig::new(song(1, 8), frame_number));
    rig.play();
    rig.until_position(BAR);
    rig.engine.stop(0, Rest::Start);
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    assert!(!rig.engine.keep_going());
    rig.blocks(50);
    assert_eq!(rig.engine.status().phase, Phase::Stopped);
}

#[test]
fn a_part_that_is_over_cannot_be_repeated() {
    let mut rig = silent_click(Rig::new(song(1, 16), frame_number));
    rig.play();
    rig.until_position(SECTION + 100);
    rig.engine.set_loop(Some(0));
    assert_eq!(rig.engine.status().looping, None);
    rig.engine.set_loop(Some(1));
    assert_eq!(rig.engine.status().looping, Some(1));
}

/// Dieciséis compases donde la segunda parte se repite sola, y vuelve al segundo compás de ella.
fn held() -> Rig {
    let mut song = song(1, 16);
    (song.sections[1].hold, song.sections[1].again) = (true, SECTION + BAR);
    silent_click(Rig::new(song, frame_number))
}

#[test]
fn a_held_part_goes_on_until_released() {
    let mut rig = held();
    rig.play();
    rig.until_position(SECTION + 1000);
    assert_eq!(rig.engine.status().looping, Some(1));
    for _ in 0..3 {
        rig.until_position(2 * SECTION - BAR);
        rig.until(|engine| engine.status().position < SECTION + 2 * BAR);
    }
    rig.engine.set_loop(None);
    // Suelta, no se vuelve a agarrar.
    rig.until_position(2 * SECTION + BAR);
    rig.blocks(1);
    assert_eq!(rig.engine.status().looping, None);
    let heard = stretches(&rig.heard());
    let end = 2 * SECTION - FADE - 1;
    assert_eq!(heard[..3], [(0, end), (SECTION + BAR, end), (SECTION + BAR, end)]);
    assert_eq!((heard.len(), heard[3].0), (4, SECTION + BAR));
    assert_eq!(rig.engine.status().dropouts, 0);
}

#[test]
fn a_held_part_keeps_what_comes_early_for_the_way_out() {
    let mut song = song(1, 16);
    (song.sections[1].hold, song.sections[1].until) = (true, 2 * SECTION - BAR);
    song.sections[2].early = 2 * BEAT;
    let mut rig = silent_click(Rig::new(song, frame_number));
    rig.play();
    for _ in 0..2 {
        rig.until_position(2 * SECTION - 2 * BAR);
        rig.until(|engine| engine.status().position < SECTION + BAR);
    }
    rig.engine.jump(2 * SECTION, When::Bar);
    rig.until_position(2 * SECTION + BAR);
    let heard = stretches(&rig.heard());
    let end = 2 * SECTION - BAR - FADE - 1;
    assert_eq!(heard[..2], [(0, end), (SECTION, end)]);
    assert_eq!((heard.len(), heard[2].0, heard[3].0), (4, SECTION, 2 * SECTION - 2 * BEAT));
    // Se fue en un compás, y no al terminar la vuelta.
    assert_eq!((heard[2].1 + 1 + FADE + 2 * BEAT - SECTION) % BAR, 0);
    assert_eq!(rig.engine.status().dropouts, 0);
}

#[test]
fn a_held_part_entered_after_its_turn_goes_back_at_the_next_bar() {
    let mut song = song(1, 16);
    (song.sections[1].hold, song.sections[1].until) = (true, 2 * SECTION - 2 * BAR);
    let mut rig = silent_click(Rig::new(song, frame_number));
    rig.engine.jump(2 * SECTION - BAR - BEAT, When::Now);
    rig.play();
    rig.until(|engine| engine.status().position < SECTION + BAR);
    rig.until_position(SECTION + BEAT);
    let heard = stretches(&rig.heard());
    assert_eq!(heard[0], (2 * SECTION - BAR - BEAT, 2 * SECTION - BAR - FADE - 1));
    assert_eq!(heard[1].0, SECTION);
}

#[test]
fn coming_back_to_a_held_part_holds_it_again() {
    let mut rig = held();
    rig.engine.jump(SECTION, When::Now);
    rig.play();
    rig.until_position(SECTION + BAR);
    rig.engine.set_loop(None);
    // Después de una pausa sigue suelta, porque así estaba.
    pause_and_return(&mut rig, SECTION + BAR, true);
    rig.until_position(SECTION + 2 * BAR);
    assert_eq!(rig.engine.status().looping, None);
    // Elegirla de nuevo es volver a empezarla: sonando, y también parada.
    rig.engine.jump(SECTION, When::Bar);
    rig.until(|engine| engine.status().position < SECTION + BAR);
    rig.blocks(1);
    assert_eq!(rig.engine.status().looping, Some(1));
    rig.engine.set_loop(None);
    pause_and_return(&mut rig, SECTION, false);
    rig.until_position(SECTION + 1000);
    assert_eq!(rig.engine.status().looping, Some(1));
    // Con un salto pedido se va igual, y no sigue repitiendo.
    rig.engine.jump(3 * SECTION, When::Bar);
    rig.until_position(3 * SECTION + 1000);
    assert_eq!(rig.engine.status().looping, None);
}

#[test]
fn a_part_without_click_counts_only_the_way_out() {
    let mut song = song(1, 16);
    (song.sections[1].quiet, song.sections[1].hold) = (true, true);
    let mut rig = Rig::new(song, |_, _, _| 0.0);
    rig.blocks(40);
    rig.left.clear();
    rig.play();
    rig.until_position(SECTION + 3 * BAR);
    rig.until(|engine| engine.status().position < SECTION + BAR);
    rig.engine.set_loop(None);
    rig.until_position(2 * SECTION + BEAT);
    let clicks = onsets(&rig.left);
    let beats: Vec<_> = clicks.iter().map(|at| (at - clicks[0]) / BEAT).collect();
    // La primera parte, el último compás de la segunda vuelta y lo que sigue.
    let expected: Vec<i64> = (0..16).chain(44..49).collect();
    assert_eq!(beats[..expected.len()], expected);
}

#[test]
fn the_band_comes_back_right_with_the_next_part() {
    // Sola al terminar la parte, y también con un salto.
    for jump in [None, Some(When::Bar), Some(When::Now)] {
        let mut rig = band_and_guide();
        rig.play();
        rig.engine.lower_band(true, 0);
        rig.until_position(BAR + 1000);
        rig.engine.return_band();
        assert!(rig.engine.status().lowered);
        let to = if let Some(when) = jump {
            rig.engine.jump(2 * SECTION, when);
            2 * SECTION
        } else {
            SECTION
        };
        rig.until_position(to + BAR);
        rig.blocks(1);
        assert!(!rig.engine.status().lowered);
        let heard = rig.heard();
        let start = heard.iter().position(|frame| *frame == to + FADE);
        let back = start.expect("la banda no volvió") - FADE as usize;
        assert_eq!(heard[back + 20], to + 20, "{jump:?}");
        assert!(heard[(BAR / 2) as usize..back - 2 * FADE as usize].iter().all(|at| *at == -1));
    }
}

#[test]
fn the_band_still_waits_for_the_next_part_after_a_pause() {
    let mut rig = band_and_guide();
    rig.play();
    rig.engine.set_loop(Some(0));
    rig.engine.lower_band(true, 0);
    rig.engine.return_band();
    rig.until_position(BAR + 1000);
    rig.engine.stop(0, Rest::Here);
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    rig.engine.enter(BAR, 4, true);
    rig.until_position(3 * BAR);
    // Dar otra vuelta tampoco la trae.
    rig.until(|engine| engine.status().position < BAR);
    rig.blocks(40);
    assert!(rig.engine.status().lowered);
    rig.engine.set_loop(None);
    rig.until_position(SECTION + BAR);
    assert!(!rig.engine.status().lowered);
}

#[test]
fn the_band_can_be_away_from_the_count_on() {
    let mut rig = band_and_guide();
    rig.engine.enter(SECTION, 4, false);
    rig.until(|engine| engine.status().phase == Phase::CountIn);
    rig.engine.lower_band(true, 0);
    rig.engine.return_band();
    rig.until_position(SECTION + BAR);
    assert!(rig.engine.status().lowered, "es la parte por la que se entró");
    rig.until_position(2 * SECTION + BAR);
    assert!(!rig.engine.status().lowered);

    // Si en la cuenta se elige otra parte, vuelve ahí mismo.
    let mut rig = band_and_guide();
    rig.engine.enter(SECTION, 4, false);
    rig.until(|engine| engine.status().phase == Phase::CountIn);
    rig.engine.lower_band(true, 0);
    rig.engine.return_band();
    rig.engine.jump(2 * SECTION, When::Now);
    rig.until_position(2 * SECTION + BEAT);
    assert!(!rig.engine.status().lowered);
}

#[test]
fn the_band_comes_back_when_the_last_part_starts_again() {
    let mut rig = band_and_guide();
    rig.engine.jump(3 * SECTION, When::Now);
    rig.play();
    rig.engine.set_loop(Some(3));
    rig.engine.lower_band(true, 0);
    rig.engine.return_band();
    rig.until_position(3 * SECTION + BAR);
    rig.engine.jump(3 * SECTION, When::SectionEnd);
    rig.until_position(4 * SECTION - BAR);
    assert!(rig.engine.status().lowered);
    rig.until(|engine| engine.status().position < 3 * SECTION + BAR);
    rig.blocks(2);
    let status = rig.engine.status();
    assert!(!status.lowered);
    assert_eq!(status.looping, None);
}

#[test]
fn raising_the_band_by_hand_or_starting_over_forgets_the_return() {
    let mut rig = band_and_guide();
    rig.play();
    // Con la banda arriba no hay nada que esperar.
    rig.engine.return_band();
    rig.engine.lower_band(true, 0);
    rig.until_position(SECTION + BAR);
    assert!(rig.engine.status().lowered);
    rig.engine.return_band();
    rig.engine.lower_band(false, 0);
    rig.engine.lower_band(true, 0);
    rig.until_position(2 * SECTION + BAR);
    assert!(rig.engine.status().lowered);
}

#[test]
fn going_back_in_as_the_song_ends_is_not_lost() {
    let mut rig = silent_click(Rig::new(song(1, 8), frame_number));
    rig.play();
    rig.until_position(8 * BAR - FADE / 2);
    rig.engine.enter(SECTION, 4, false);
    rig.until(|engine| engine.status().phase == Phase::CountIn);
    assert_eq!(rig.engine.status().entry, SECTION);
}

#[test]
fn jumping_to_what_comes_next_sounds_the_same() {
    let mut rig = silent_click(Rig::new(song(1, 16), |_, _, _| 0.5));
    rig.play();
    rig.until_position(3 * BAR + 1000);
    rig.engine.jump(SECTION, When::Bar);
    rig.until_position(SECTION + BAR);
    let settled = &rig.left[2000..];
    assert!(settled.iter().all(|sample| (sample - 0.5).abs() < 1e-4));
}

#[test]
fn a_late_change_of_entry_counts_a_whole_bar_more() {
    let mut rig = Rig::new(song(1, 16), frame_number);
    rig.engine.set_stem(0, 1.0, Route::LEFT);
    rig.engine.set_click(1.0, Route::RIGHT);
    rig.blocks(40);
    rig.right.clear();
    rig.left.clear();
    rig.engine.enter(SECTION, 4, false);
    rig.blocks((4 * BEAT / 128) as usize - 20);
    // Faltan 50 milisegundos para entrar, y lo nuevo tarda un segundo.
    rig.feed.delay = 300;
    rig.engine.jump(2 * SECTION, When::Now);
    rig.until_position(2 * SECTION + BAR);
    let latency = rig.engine.latency();
    assert_eq!(rig.heard()[8 * BEAT as usize + latency], 2 * SECTION);
    let clicks: Vec<_> = (0..12).map(|n| n * BEAT + latency as i64).collect();
    assert_eq!(onsets(&rig.right)[..12], clicks);
}

#[test]
fn pausing_the_count_does_not_cut_the_click() {
    let ring = |pause: bool| {
        let mut rig = Rig::new(song(1, 8), |_, _, _| 0.0);
        rig.blocks(40);
        rig.left.clear();
        rig.engine.enter(0, 4, false);
        rig.blocks(5);
        if pause {
            rig.engine.stop(5000, Rest::Here);
        }
        rig.blocks(40);
        rig.left
    };
    assert_eq!(ring(true), ring(false));
}

#[test]
fn the_last_part_repeats_without_waiting_for_the_tail() {
    let mut ringing = song(1, 16);
    // Después del último compás la grabación se sigue apagando un compás más.
    ringing.sections.push(Section::at(ringing.length));
    ringing.length += BAR;
    let mut rig = silent_click(Rig::new(ringing, frame_number));
    rig.engine.jump(3 * SECTION, When::Now);
    rig.play();
    rig.engine.set_loop(Some(3));
    rig.until_position(3 * SECTION + BAR);
    rig.until(|engine| engine.status().position < 3 * SECTION + BAR);
    rig.engine.set_loop(None);
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    rig.blocks(1);
    let heard = stretches(&rig.heard());
    assert_eq!(heard[0], (3 * SECTION, 4 * SECTION - FADE - 1));
    assert_eq!(heard[1], (3 * SECTION, 4 * SECTION + BAR - 1));
}
