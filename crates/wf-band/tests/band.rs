//! La banda completa, con los instrumentos de verdad. Nadie la escucha antes de publicarla, así que se
//! controla midiendo.

use libretracks_analysis::{analyze_key, analyze_music_tempo};
use wf_band::loudness::lufs;
use wf_band::score::{Given, Part, Score, Sheet, Style};
use wf_band::sounds::{Broken, Sounds};
use wf_band::{play, Track, SAMPLE_RATE};

mod common;
use common::recorded;

const SOFT: u8 = 1;
const STRONG: u8 = 4;

/// Una parte de cada fuerza y un acorde para terminar.
fn song(style: Style, (beats_per_bar, beat_unit): (u32, u32), bpm: f64) -> Sheet {
    let chords = |names: &[&str]| -> Vec<Given> {
        names.iter().map(|name| Given((*name).into(), f64::from(beats_per_bar))).collect()
    };
    let mut parts: Vec<Part> = (SOFT..=STRONG)
        .map(|strength| Part { strength, chords: chords(&["G", "D/F#", "Em7", "Cadd9"]) })
        .collect();
    parts.push(Part { strength: STRONG, chords: chords(&["G"]) });
    Score { bpm, beats_per_bar, beat_unit, style, parts }.sheet().unwrap()
}

fn played(sounds: &Sounds, sheet: &Sheet, track: Track) -> Vec<f32> {
    let mut sound = Vec::new();
    let mut last = 0.0;
    play(sounds, sheet, track, |piece, done| {
        assert!(done > last, "{track:?}: {done} después de {last}");
        last = done;
        sound.extend_from_slice(piece);
        Ok::<_, Broken>(())
    })
    .unwrap();
    assert_eq!(last, 1.0);
    assert_eq!(sound.len() as u64, sheet.frames() * 2, "{track:?}");
    sound
}

fn peak(sound: &[f32]) -> f32 {
    sound.iter().fold(0.0, |peak, sample| peak.max(sample.abs()))
}

/// Cuánto suena cada parte, de la más suave a la más fuerte.
fn levels(sheet: &Sheet, sound: &[f32]) -> [f64; 4] {
    let at = |bar: usize| sheet.time(bar, 0) as usize * 2;
    [0, 4, 8, 12].map(|bar| lufs(&sound[at(bar)..at(bar + 4)], SAMPLE_RATE))
}

fn check(style: Style, meter: (u32, u32), bpm: f64) {
    let sounds = recorded();
    let sheet = song(style, meter, bpm);
    let mut mix = vec![0.0; sheet.frames() as usize * 2];
    for track in Track::ALL {
        let sound = played(&sounds, &sheet, track);
        assert!(sound.iter().all(|sample| sample.is_finite()), "{track:?}");
        assert!((0.08..=1.0).contains(&peak(&sound)), "{track:?}: pico {}", peak(&sound));
        let offset = sound.iter().sum::<f32>() / sound.len() as f32;
        assert!(offset.abs() < 0.001, "{track:?}: corrimiento de {offset}");
        // Termina en silencio: si no, el final se cortaría de golpe.
        let end = peak(&sound[sound.len() - 200..]);
        assert!(end < 0.002, "{track:?}: termina en {end}");
        if track.is_mono() {
            assert!(sound.chunks_exact(2).all(|frame| frame[0] == frame[1]), "{track:?}");
        }
        // Con todos tocando, nadie queda tapado ni tapa a los demás.
        let [.., strong] = levels(&sheet, &sound);
        assert!((-34.0..-17.0).contains(&strong), "{track:?}: {strong:.1} LUFS");
        mix.iter_mut().zip(&sound).for_each(|(total, sample)| *total += sample);
    }
    let levels = levels(&sheet, &mix);
    println!("{style:?} {meter:?}: {levels:.1?}, pico {:.2}", peak(&mix));
    assert!((-18.0..-13.5).contains(&levels[3]), "{levels:?}");
    assert!(levels[0] > -30.0, "{levels:?}");
    // Cada parte levanta un poco más que la anterior.
    assert!(levels.windows(2).all(|pair| pair[1] - pair[0] > 1.0), "{levels:?}");
    // Del resto se ocupa el limitador.
    assert!(peak(&mix) < 1.5, "pico de la mezcla: {}", peak(&mix));
}

#[test]
fn a_calm_song_is_balanced() {
    check(Style::Calm, (4, 4), 70.0);
}

#[test]
fn a_steady_song_is_balanced() {
    check(Style::Steady, (4, 4), 96.0);
}

#[test]
fn a_driving_song_is_balanced() {
    check(Style::Driving, (4, 4), 136.0);
}

#[test]
fn a_cumbia_is_balanced() {
    check(Style::Cumbia, (4, 4), 92.0);
}

#[test]
fn a_waltz_is_balanced() {
    check(Style::Calm, (3, 4), 88.0);
}

#[test]
fn a_song_in_six_is_balanced() {
    check(Style::Steady, (6, 8), 84.0);
}

/// El click lo pone el motor de la app: si la banda no cae justo, se nota enseguida.
#[test]
fn the_first_beat_lands_where_it_should() {
    let sounds = recorded();
    for (meter, bpm) in [((4, 4), 97.3), ((4, 4), 141.0), ((3, 4), 111.7), ((6, 8), 80.9)] {
        let sheet = song(Style::Steady, meter, bpm);
        let drums = played(&sounds, &sheet, Track::Drums);
        for bar in 8..16 {
            let time = sheet.time(bar, 0);
            let late = 1000.0 * (hit(&drums, time) - time) / f64::from(SAMPLE_RATE);
            assert!(late.abs() < 8.0, "{meter:?}, compás {bar}: {late:.1} ms");
        }
    }
}

/// En qué cuadro empieza el golpe más cercano a ese lugar: donde más sube el sonido.
fn hit(sound: &[f32], near: f64) -> f64 {
    const PIECE: usize = 44;
    let energy = |from: usize| -> f32 {
        sound[from * 2..(from + PIECE) * 2].iter().map(|sample| sample * sample).sum()
    };
    let from = (near as usize).saturating_sub(40 * PIECE);
    let pieces: Vec<f32> = (0..80).map(|n| energy(from + n * PIECE)).collect();
    let most = pieces.iter().copied().fold(0.0, f32::max);
    let before = pieces[..25].iter().copied().fold(0.0, f32::max);
    let start = pieces.iter().position(|piece| *piece > before + 0.15 * (most - before)).unwrap();
    (from + start * PIECE) as f64
}

/// Si la app, escuchando, reconoce el tempo y el tono, los va a reconocer cualquiera.
#[test]
fn the_app_hears_the_same_tempo_and_key() {
    let sounds = recorded();
    let mono = |sound: &[f32]| -> Vec<f32> {
        sound.chunks_exact(2).map(|frame| (frame[0] + frame[1]) / 2.0).collect()
    };
    let sheet = song(Style::Steady, (4, 4), 96.0);
    let tempo = analyze_music_tempo(&mono(&played(&sounds, &sheet, Track::Drums)), SAMPLE_RATE, 4);
    assert!((tempo.segments[0].bpm - 96.0).abs() < 0.5, "{}", tempo.segments[0].bpm);
    let mut chords = vec![0.0; sheet.frames() as usize];
    for track in [Track::Bass, Track::Acoustic, Track::Piano, Track::Organ, Track::Strings] {
        let sound = mono(&played(&sounds, &sheet, track));
        chords.iter_mut().zip(sound).for_each(|(total, sample)| *total += sample);
    }
    assert_eq!(analyze_key(&chords, SAMPLE_RATE).key.as_deref(), Some("G"));
}

#[test]
fn it_plays_the_same_every_time() {
    let sounds = recorded();
    let sheet = song(Style::Cumbia, (4, 4), 92.0);
    for track in [Track::Percussion, Track::Electric] {
        assert!(played(&sounds, &sheet, track) == played(&sounds, &sheet, track), "{track:?}");
    }
}

/// Quien la pide puede arrepentirse: no se sigue tocando para nadie.
#[test]
fn it_stops_when_asked_to() {
    let mut pieces = 0;
    let stopped = play(&recorded(), &song(Style::Calm, (4, 4), 70.0), Track::Bass, |_, _| {
        pieces += 1;
        if pieces == 3 {
            Err(Broken)
        } else {
            Ok(())
        }
    });
    assert_eq!(stopped, Err(Broken));
    assert_eq!(pieces, 3);
}
