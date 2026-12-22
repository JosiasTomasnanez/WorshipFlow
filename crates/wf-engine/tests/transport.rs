//! Cada muestra de prueba dice qué cuadro de la canción es. Escuchando la salida se sabe
//! exactamente por dónde pasó el motor.

mod common;

use common::{frame_number, noise, song, Dice, Rig, BAR, BEAT, FADE, RATE, SECTION};
use wf_engine::{Phase, Rest, Route, When};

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
    assert!(rig.engine.stem_level(0) > 0.01, "las pistas estaban calladas");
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
