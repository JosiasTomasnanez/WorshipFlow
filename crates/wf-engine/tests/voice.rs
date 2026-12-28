//! La voz que avisa qué parte viene. Cada palabra de prueba suena a un nivel distinto: escuchando la salida se
//! sabe cuál se dijo y en qué cuadro empezó.

mod common;

use common::{song, Content, Rig, BAR, BEAT, FADE, SECTION};
use wf_engine::{Beat, Phase, Rest, Role, Route, Section, Song, Speech, Telling, When};

/// Cuánto antes del golpe empieza cada palabra.
const LEAD: i64 = 2000;
const NUMBERS: usize = 6;
const LEVEL: f32 = 0.01;

/// Seis números cortos y cuatro nombres, que duran un golpe o poco más.
fn speech(name: i64) -> Speech {
    let word = |n: usize| {
        let length = if n < NUMBERS { BEAT / 2 } else { name };
        vec![(n + 1) as f32 * LEVEL; (LEAD + length) as usize]
    };
    Speech {
        words: (0..NUMBERS + 4).map(word).collect(),
        numbers: NUMBERS,
        lead: LEAD,
        ..Speech::default()
    }
}

/// Un motor donde solo suena la voz. Las partes se llaman A, B, C y D.
fn talking(song: Song, name: i64) -> Rig {
    talking_over(song, name, |_, _, _| 0.0)
}

fn talking_over(mut song: Song, name: i64, content: Content) -> Rig {
    for (at, section) in song.sections.iter_mut().enumerate() {
        section.name = Some(NUMBERS + at % 4);
    }
    let mut rig = Rig::new(song, content);
    rig.engine.set_speech(speech(name));
    rig.engine.set_click(0.0, Route::STEREO);
    rig.blocks(40);
    rig.left.clear();
    rig
}

fn short(bars: i64) -> Rig {
    talking(song(1, bars), BEAT * 9 / 10)
}

/// Lo que se fue diciendo, y en qué golpe contando desde el cuadro `offset`. Los números van tal cual y los nombres
/// con su letra. Falla si algo no cae en su lugar.
fn said_from(rig: &Rig, offset: i64) -> Vec<(i64, char)> {
    let mut found = Vec::new();
    let mut before = 0.0;
    let mut steady = 0;
    let mut last = 0.0;
    for (at, sample) in rig.left.iter().enumerate() {
        steady = if (*sample - before).abs() < 1e-6 { steady + 1 } else { 0 };
        before = *sample;
        // Un nivel nuevo que se queda quieto es una palabra que empezó: el corte dura unos cuadros.
        if steady == 300 && *sample != last {
            last = *sample;
            if *sample > 0.0 {
                let word = (*sample / LEVEL).round() as usize - 1;
                found.push((at as i64 - 300, word));
            }
        }
    }
    let latency = rig.engine.latency() as i64;
    let name = |word: usize| {
        let sign = if word < NUMBERS { b'1' + word as u8 } else { b'A' + (word - NUMBERS) as u8 };
        char::from(sign)
    };
    let place = |(at, word): (i64, usize)| {
        let start = at - latency - offset;
        let beat = (start + LEAD + BEAT / 2).div_euclid(BEAT);
        let late = start + LEAD - beat * BEAT;
        // El margen es lo que tarda en apagarse la palabra de antes.
        assert!((0..300).contains(&late), "{} cayó {late} cuadros después del golpe", name(word));
        (beat, name(word))
    };
    found.into_iter().map(place).collect()
}

/// Lo que se cuenta en un compás de cuatro antes de entrar en `beat`.
fn bar(beat: i64, name: char) -> [(i64, char); 4] {
    [(beat - 4, name), (beat - 3, '2'), (beat - 2, '3'), (beat - 1, '4')]
}

#[test]
fn announces_the_part_that_comes_next_and_counts() {
    let mut rig = short(16);
    rig.play();
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    let start = FADE;
    let expected: Vec<_> = [(16, 'B'), (32, 'C'), (48, 'D')]
        .into_iter()
        .flat_map(|(beat, name)| bar(beat, name))
        .collect();
    // Al terminar la canción no viene nada.
    assert_eq!(said_from(&rig, start), expected);
}

#[test]
fn a_long_name_takes_the_place_of_the_numbers_it_covers() {
    for (length, numbers) in [(BEAT * 9 / 10, "234"), (BEAT * 3 / 2, "34"), (BEAT * 5 / 2, "4")] {
        let mut rig = talking(song(1, 8), length);
        rig.play();
        rig.until_position(SECTION + BAR);
        let heard: String = said_from(&rig, FADE).into_iter().map(|(_, word)| word).collect();
        assert_eq!(heard, format!("B{numbers}"));
    }
}

#[test]
fn a_number_the_name_just_said_is_not_repeated() {
    // «B dos, tres, cuatro», aunque el nombre sea corto. Si termina con otro número, se cuenta entero.
    for (ends, numbers) in [(2, "34"), (1, "234"), (3, "234")] {
        let mut rig = short(8);
        let words = speech(BEAT * 9 / 10);
        let names = [vec![0; NUMBERS], vec![ends; 4]].concat();
        rig.engine.set_speech(Speech { ends: names, ..words });
        rig.play();
        rig.until_position(SECTION + BAR);
        let heard: String = said_from(&rig, FADE).into_iter().map(|(_, word)| word).collect();
        assert_eq!(heard, format!("B{numbers}"));
    }
}

#[test]
fn a_jump_is_announced_instead_of_what_was_coming() {
    let mut rig = short(16);
    rig.play();
    rig.until_position(BAR);
    rig.engine.jump(3 * SECTION, When::SectionEnd);
    rig.until_position(3 * SECTION + BAR);
    assert_eq!(said_from(&rig, FADE), bar(16, 'D'));
}

#[test]
fn it_can_say_only_the_name() {
    let mut rig = short(12);
    rig.engine.set_telling(Telling::Name);
    rig.play();
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    assert_eq!(said_from(&rig, FADE), [(12, 'B'), (28, 'C')]);

    // También en la cuenta.
    let mut rig = short(12);
    rig.engine.set_telling(Telling::Name);
    rig.engine.enter(SECTION, 4, false);
    rig.until_position(SECTION + BAR);
    assert_eq!(said_late(&rig), "B");
}

#[test]
fn a_part_can_be_announced_its_own_way() {
    let own = |general: Telling, follows: bool| {
        let mut song = song(1, 16);
        song.sections[1].tell = Some(Telling::Nothing);
        song.sections[2].tell = Some(Telling::Count);
        song.sections[3].tell = Some(Telling::Name);
        let mut rig = talking(song, BEAT * 9 / 10);
        rig.engine.set_telling(general);
        rig.engine.follow_shades(follows);
        rig.play();
        rig.until(|engine| engine.status().phase == Phase::Stopped);
        said_late(&rig)
    };
    assert_eq!(own(Telling::Count, true), "C234D");
    assert_eq!(own(Telling::Name, true), "C234D");
    // Si prefieren que no cambie nada solo, van todas como las demás.
    assert_eq!(own(Telling::Count, false), "B234C234D234");
    assert_eq!(own(Telling::Name, false), "BCD");
}

#[test]
fn the_songs_own_voice_gives_way_to_what_was_chosen_for_a_part() {
    let mut chosen = song(2, 16);
    chosen.sections[1].tell = Some(Telling::Nothing);
    chosen.sections[2].tell = Some(Telling::Name);
    chosen.sections[3].tell = Some(Telling::Count);
    let mut rig = with_its_own_voice(chosen);
    rig.play();
    rig.until_position(4 * SECTION - BEAT);
    // La grabada nombra y cuenta: para la última está bien así.
    assert_eq!(said_from(&rig, FADE), [(28, 'C')]);
    assert_eq!(hushed(&rig), [(7.5, 16.0), (23.5, 32.0)]);
}

#[test]
fn the_app_counts_while_the_band_swells() {
    let mut rig = with_its_own_voice(song(2, 16));
    rig.engine.set_swell(true);
    rig.engine.enter(2 * SECTION, 8, false);
    rig.until_position(2 * SECTION + BAR);
    // La grabada estaría diciendo lo que sigue, pero nadie sabe si es lo mismo: espera a que se entre.
    assert_eq!(said_late(&rig), "C1234");
    let heard = rig.right.iter().position(|sample| *sample > 0.0).unwrap() as i64;
    assert!((0..200).contains(&(heard - rig.engine.latency() as i64 - 8 * BEAT)), "{heard}");
}

#[test]
fn a_change_of_mind_is_said_again() {
    let mut rig = short(16);
    rig.play();
    // Ya dijo «B» y «dos».
    rig.until_position(3 * BAR + BEAT + 100);
    rig.engine.jump(2 * SECTION, When::SectionEnd);
    rig.until_position(3 * BAR + 2 * BEAT + 100);
    // Y arrepentirse, también.
    rig.engine.cancel_jump();
    rig.until_position(SECTION + BAR);
    assert_eq!(said_from(&rig, FADE), [(12, 'B'), (13, '2'), (14, 'C'), (15, 'B')]);
}

#[test]
fn a_late_jump_is_announced_if_there_is_time() {
    for (asked, expected) in [
        (0, vec![(5, 'C'), (6, '3'), (7, '4')]),
        (1, vec![(6, 'C'), (7, '4')]),
        (2, vec![(7, 'C')]),
        // Falta menos de un golpe: la voz ya no llega a decir nada, y se va igual.
        (3, vec![]),
    ] {
        let mut rig = short(16);
        rig.play();
        rig.until_position(BAR + asked * BEAT + 1000);
        rig.engine.jump(2 * SECTION, When::Bar);
        rig.until_position(2 * SECTION + BAR);
        assert_eq!(said_from(&rig, FADE), expected, "pedido en el golpe {asked}");
    }
}

#[test]
fn a_name_that_does_not_fit_leaves_only_the_count() {
    let mut rig = talking(song(1, 16), 2 * BEAT);
    rig.play();
    rig.until_position(BAR + 2 * BEAT + 1000);
    rig.engine.jump(2 * SECTION, When::Bar);
    rig.until_position(2 * SECTION + BAR);
    assert_eq!(said_from(&rig, FADE), [(7, '4')]);
}

#[test]
fn every_turn_of_a_repeated_part_is_announced() {
    let mut rig = short(16);
    rig.play();
    rig.until_position(1000);
    rig.engine.set_loop(Some(0));
    for _ in 0..2 {
        rig.until_position(3 * BAR + 3 * BEAT);
        rig.until(|engine| engine.status().position < BAR);
    }
    rig.engine.set_loop(None);
    rig.until_position(SECTION + BAR);
    let expected = [bar(16, 'A'), bar(32, 'A'), bar(48, 'B')].concat();
    assert_eq!(said_from(&rig, FADE), expected);
}

#[test]
fn nobody_talks_over_a_prayer() {
    // Una parte que da vueltas sola se anuncia al entrar y al salir, y nada más.
    let mut song = song(1, 16);
    song.sections[1].hold = true;
    let mut rig = talking(song, BEAT / 2);
    rig.play();
    for _ in 0..2 {
        rig.until_position(2 * SECTION - BEAT);
        rig.until(|engine| engine.status().position < SECTION + BAR);
    }
    rig.engine.jump(2 * SECTION, When::SectionEnd);
    rig.until_position(2 * SECTION + BAR);
    assert_eq!(said_from(&rig, FADE), [bar(16, 'B'), bar(64, 'C')].concat());

    // Y lo mismo con la banda baja.
    let mut rig = short(16);
    rig.play();
    rig.engine.set_loop(Some(0));
    rig.engine.lower_band(true, 0);
    rig.until_position(3 * BAR + 3 * BEAT);
    rig.until(|engine| engine.status().position < BAR);
    rig.engine.set_loop(None);
    rig.until_position(SECTION + BAR);
    assert_eq!(said_from(&rig, FADE), bar(32, 'B'));
}

#[test]
fn the_count_before_starting_says_where_it_enters() {
    let mut rig = short(16);
    rig.engine.enter(2 * SECTION, 4, false);
    rig.until_position(2 * SECTION + BAR);
    // El primer golpe suena al tocar el botón: ahí la palabra no puede empezar antes.
    let latency = rig.engine.latency();
    assert_eq!(rig.left.iter().position(|sample| *sample > 0.0), Some(latency));
    assert!((rig.left[latency + 100] - (NUMBERS + 3) as f32 * LEVEL).abs() < 1e-6);
    rig.left[..latency + (BEAT - LEAD) as usize].fill(0.0);
    assert_eq!(said_from(&rig, 0), [(1, '2'), (2, '3'), (3, '4')]);
}

#[test]
fn a_two_bar_count_says_the_name_first_and_then_every_number() {
    let mut rig = short(16);
    rig.engine.enter(SECTION, 8, false);
    rig.until_position(SECTION + BAR);
    let heard = said_late(&rig);
    assert_eq!(heard, "B1234");
}

/// Solo qué se dijo, sin mirar cuándo.
fn said_late(rig: &Rig) -> String {
    let mut found = String::new();
    let mut last = 0.0;
    let mut steady = 0;
    let mut before = 0.0;
    for sample in &rig.left {
        steady = if (*sample - before).abs() < 1e-6 { steady + 1 } else { 0 };
        before = *sample;
        if steady == 300 && *sample != last {
            last = *sample;
            let word = (*sample / LEVEL).round() as usize;
            match word {
                0 => {}
                1..=NUMBERS => found.push((b'0' + word as u8) as char),
                _ => found.push((b'A' + (word - NUMBERS - 1) as u8) as char),
            }
        }
    }
    found
}

#[test]
fn a_part_that_comes_early_does_not_interrupt_the_count() {
    let mut song = song(1, 16);
    song.sections[1].early = 2 * BEAT;
    song.sections[2].early = BEAT + 100;
    let mut rig = talking(song.clone(), BEAT * 9 / 10);
    rig.play();
    rig.until_position(BAR);
    rig.engine.jump(2 * SECTION, When::SectionEnd);
    rig.until_position(2 * SECTION + BAR);
    assert_eq!(said_from(&rig, FADE), bar(16, 'C'));

    let mut rig = talking(song, BEAT * 9 / 10);
    rig.engine.enter(SECTION, 4, false);
    rig.until_position(SECTION + BAR);
    assert_eq!(said_late(&rig), "B234");
}

#[test]
fn stopping_silences_the_voice() {
    let mut rig = short(16);
    rig.play();
    rig.until_position(3 * BAR + 100);
    rig.engine.stop(0, Rest::Here);
    rig.blocks(20);
    rig.left.clear();
    rig.blocks(400);
    assert!(rig.left.iter().all(|sample| *sample == 0.0));
    // Al volver se anuncia la parte en la que se entra, y después lo que sigue.
    rig.engine.enter(3 * BAR, 4, true);
    rig.until_position(SECTION + BAR);
    assert_eq!(said_late(&rig), "A234B234");
}

#[test]
fn without_a_name_there_is_only_a_count() {
    let mut song = song(1, 8);
    song.sections[1].name = None;
    let mut rig = Rig::new(song, |_, _, _| 0.0);
    rig.engine.set_speech(speech(BEAT));
    rig.engine.set_click(0.0, Route::STEREO);
    rig.play();
    rig.until_position(SECTION + BAR);
    assert_eq!(said_late(&rig), "1234");
}

#[test]
fn compound_meters_are_counted_in_two() {
    // Seis por ocho a 0,2 segundos por corchea: doce compases, partes de cuatro.
    let eighth = 8820;
    let song = Song {
        stems: 1,
        length: 12 * 6 * eighth,
        beats: (0..72).map(|n| Beat { frame: n * eighth, downbeat: n % 6 == 0 }).collect(),
        sections: (0..3).map(|n| Section::at(n * 24 * eighth)).collect(),
    };
    let mut rig = talking(song, 2 * eighth);
    rig.play();
    rig.until_position(25 * eighth);
    // El nombre va un compás antes, y en el último se cuenta: uno, dos.
    assert_eq!(said_late(&rig), "B12");
}

/// Una canción que trae su propia voz, grabada en la segunda pista. Va por la derecha y suena siempre igual, así
/// se ve cuándo la callan. La de la app va por la izquierda.
fn with_its_own_voice(song: Song) -> Rig {
    let mut rig = talking_over(song, BEAT * 9 / 10, |stem, _, _| stem as f32 * 0.5);
    rig.engine.set_role(1, Role::Cues);
    rig.engine.set_stem(1, 1.0, Route::RIGHT);
    rig.engine.set_voice(1.0, Route::LEFT);
    rig.blocks(10);
    (rig.left, rig.right) = (Vec::new(), Vec::new());
    rig
}

/// Entre qué golpes estuvo callada la voz grabada, desde que empezó a sonar, en medios golpes.
fn hushed(rig: &Rig) -> Vec<(f32, f32)> {
    let half = |at: usize| {
        let since = at as i64 - rig.engine.latency() as i64 - FADE;
        (since as f32 / BEAT as f32 * 2.0).round() / 2.0
    };
    let start = rig.right.iter().position(|sample| *sample > 0.0).expect("nunca sonó");
    let mut found = Vec::new();
    let mut from = None;
    for (at, sample) in rig.right.iter().enumerate().skip(start) {
        match (*sample == 0.0, from) {
            (true, None) => from = Some(at),
            (false, Some(since)) => {
                found.push((half(since), half(at)));
                from = None;
            }
            _ => {}
        }
    }
    found
}

#[test]
fn the_songs_own_voice_speaks_when_it_is_right() {
    let mut rig = with_its_own_voice(song(2, 16));
    rig.play();
    rig.until_position(4 * SECTION - BEAT);
    assert_eq!(said_from(&rig, FADE), []);
    assert_eq!(hushed(&rig), []);
}

#[test]
fn the_songs_own_voice_is_hushed_when_it_would_be_wrong() {
    // Se pidió un salto: lo grabado anunciaría la que venía.
    let mut rig = with_its_own_voice(song(2, 16));
    rig.play();
    rig.until_position(BAR);
    rig.engine.jump(3 * SECTION, When::SectionEnd);
    rig.until_position(3 * SECTION + BAR);
    assert_eq!(said_from(&rig, FADE), bar(16, 'D'));
    assert_eq!(hushed(&rig), [(7.5, 16.0)]);

    // Le cambiaron el orden: después de la primera venía otra.
    let mut moved = song(2, 16);
    moved.sections[0].flows = false;
    let mut rig = with_its_own_voice(moved);
    rig.play();
    rig.until_position(4 * SECTION - BEAT);
    assert_eq!(said_from(&rig, FADE), bar(16, 'B'));
    assert_eq!(hushed(&rig), [(7.5, 16.0)]);
}

#[test]
fn what_rings_after_the_last_part_is_not_announced() {
    let mut ending = song(1, 12);
    ending.sections[2].tail = true;
    let mut rig = talking(ending, BEAT * 9 / 10);
    rig.play();
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    assert_eq!(said_from(&rig, FADE), bar(16, 'B'));
}

#[test]
fn a_song_that_ends_sooner_does_not_announce_more() {
    let mut shorter = song(2, 8);
    shorter.sections[1].flows = false;
    let mut rig = with_its_own_voice(shorter);
    rig.play();
    rig.until(|engine| engine.status().phase == Phase::Stopped);
    rig.blocks(10);
    assert_eq!(said_from(&rig, FADE), []);
    let heard = rig.right.iter().rposition(|sample| *sample > 0.0).unwrap() as i64;
    let quiet = heard - rig.engine.latency() as i64 - FADE - (2 * SECTION - 2 * BAR);
    assert!((-BEAT..0).contains(&quiet), "{quiet}");
}

#[test]
fn asking_for_what_was_coming_anyway_changes_nothing() {
    let mut rig = with_its_own_voice(song(2, 16));
    rig.play();
    rig.until_position(BAR);
    rig.engine.jump(SECTION, When::SectionEnd);
    rig.until_position(SECTION + BAR);
    assert_eq!(said_from(&rig, FADE), []);
    assert_eq!(hushed(&rig), []);
}

#[test]
fn a_change_of_mind_gives_the_songs_own_voice_back() {
    let mut rig = with_its_own_voice(song(2, 16));
    rig.play();
    rig.until_position(2 * BAR);
    rig.engine.jump(2 * SECTION, When::SectionEnd);
    rig.until_position(3 * BAR + 2 * BEAT + BEAT / 2);
    rig.engine.cancel_jump();
    rig.until_position(SECTION + BAR);
    assert_eq!(said_from(&rig, FADE), [(12, 'C'), (13, '2'), (14, '3')]);
    assert_eq!(hushed(&rig), [(8.0, 14.5)]);
}

#[test]
fn a_repeated_part_does_not_promise_the_next_one() {
    // Para orar, sin la banda: nadie anuncia nada en cada vuelta.
    let mut rig = with_its_own_voice(song(2, 16));
    rig.play();
    rig.engine.set_loop(Some(0));
    rig.engine.lower_band(true, 0);
    for _ in 0..2 {
        rig.until_position(3 * BAR + 3 * BEAT);
        rig.until(|engine| engine.status().position < BAR);
    }
    // Al soltarla sigue como se grabó, y lo grabado vuelve a tener razón.
    rig.engine.set_loop(None);
    rig.until_position(SECTION + BAR);
    assert_eq!(said_from(&rig, FADE), []);
    assert_eq!(hushed(&rig), [(7.5, 16.0), (23.5, 32.0)]);

    // Con la banda se cuenta cada vuelta, y habla la de la app.
    let mut rig = with_its_own_voice(song(2, 16));
    rig.play();
    rig.engine.set_loop(Some(0));
    rig.until_position(3 * BAR + 3 * BEAT);
    rig.until(|engine| engine.status().position < BAR);
    assert_eq!(said_from(&rig, FADE), bar(16, 'A'));
}

#[test]
fn before_entering_there_is_nothing_on_tape() {
    let mut rig = with_its_own_voice(song(2, 16));
    rig.engine.enter(2 * SECTION, 4, false);
    rig.until_position(2 * SECTION + BAR);
    assert_eq!(said_late(&rig), "C234");

    // Si esa parte se adelanta, desde ahí ya se oye la voz grabada, que termina la cuenta.
    let mut early = song(2, 16);
    early.sections[2].early = 2 * BEAT;
    let mut rig = with_its_own_voice(early);
    rig.engine.enter(2 * SECTION, 4, false);
    rig.until_position(2 * SECTION + BAR);
    assert_eq!(said_late(&rig), "C2");
}

#[test]
fn the_voice_goes_where_it_is_sent() {
    let mut rig = short(16);
    rig.engine.set_voice(0.5, Route::RIGHT);
    rig.engine.set_master(0.0, 1.0);
    rig.play();
    rig.until_position(SECTION);
    assert!(rig.left.iter().all(|sample| *sample == 0.0));
    let loudest = rig.right.iter().fold(0.0_f32, |peak, sample| peak.max(*sample));
    assert!((loudest - 0.5 * (NUMBERS + 2) as f32 * LEVEL).abs() < 1e-4, "{loudest}");
    assert_eq!(rig.engine.voice_level(0), 0.0);
    assert!(rig.engine.voice_level(1) > 0.0);
}

#[test]
fn a_hint_is_said_one_bar_before_the_name() {
    // La indicación usa la palabra D, y dura dos golpes. La parte que viene es la B.
    let hinted = |length: i64| {
        let mut song = song(1, 8);
        song.sections[1].hint = Some(NUMBERS + 3);
        let mut rig = talking(song, BEAT * 9 / 10);
        let mut words = speech(BEAT * 9 / 10);
        words.words[NUMBERS + 3] = vec![(NUMBERS + 4) as f32 * LEVEL; (LEAD + length) as usize];
        rig.engine.set_speech(words);
        rig
    };
    let mut rig = hinted(BEAT * 2);
    rig.play();
    rig.until_position(SECTION + BAR);
    let beat = SECTION / BEAT;
    let expected = [vec![(beat - 8, 'D')], bar(beat, 'B').to_vec()].concat();
    assert_eq!(said_from(&rig, FADE), expected);
    // Si no entra antes del nombre, no se dice: taparía la cuenta.
    let mut rig = hinted(BEAT * 9 / 2);
    rig.play();
    rig.until_position(SECTION + BAR);
    assert_eq!(said_from(&rig, FADE), bar(beat, 'B'));
}

#[test]
fn a_part_without_a_voice_has_no_hint_either() {
    let mut song = song(1, 8);
    song.sections[1].hint = Some(NUMBERS + 3);
    song.sections[1].tell = Some(Telling::Nothing);
    let mut rig = talking(song, BEAT * 9 / 10);
    rig.play();
    rig.until_position(SECTION + BAR);
    assert_eq!(said_from(&rig, FADE), []);
}
