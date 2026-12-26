//! Toca una canción de prueba en cada estilo y mide cómo queda cada pista. Con una carpeta como argumento,
//! además las guarda en WAV para escucharlas.
//!
//! `cargo run --release -p wf-band --example listen [carpeta]`

use std::collections::BTreeMap;
use std::time::Instant;

use wf_band::loudness::lufs;
use wf_band::score::{Given, Part, Score, Style};
use wf_band::sounds::{Broken, Sounds};
use wf_band::{play, Track, SAMPLE_RATE};

const INSTRUMENTS: &str =
    concat!(env!("CARGO_MANIFEST_DIR"), "/../../apps/web/src/audio/wasm/instruments.bin");

/// Una parte de cada fuerza, y un acorde para terminar.
fn song(style: Style, (beats_per_bar, beat_unit): (u32, u32), bpm: f64) -> Score {
    let bar = f64::from(beats_per_bar);
    let chords = |names: &[&str]| names.iter().map(|name| Given((*name).into(), bar)).collect();
    let part = |strength, names: &[&str]| Part { strength, chords: chords(names) };
    let parts = vec![
        part(1, &["G", "D/F#", "Em7", "C"]),
        part(2, &["G", "D", "Em", "Cadd9", "G", "D", "Em", "C"]),
        part(3, &["C", "G", "D", "Em", "C", "G", "D", "D7"]),
        part(4, &["C", "G", "D", "Em", "C", "G", "Dsus4", "D"]),
        part(4, &["G"]),
    ];
    Score { bpm, beats_per_bar, beat_unit, style, parts }
}

fn main() {
    let folder = std::env::args().nth(1);
    let package = std::fs::read(INSTRUMENTS).expect("faltan los instrumentos");
    let sounds = Sounds::open(package).expect("los instrumentos están dañados");
    let songs = [
        ("tranquila", Style::Calm, (4, 4), 70.0),
        ("con-ritmo", Style::Steady, (4, 4), 96.0),
        ("rapida", Style::Driving, (4, 4), 136.0),
        ("cumbia", Style::Cumbia, (4, 4), 92.0),
        ("en-tres", Style::Calm, (3, 4), 88.0),
        ("en-seis", Style::Steady, (6, 8), 84.0),
    ];
    let only = std::env::args().nth(2);
    for (name, style, meter, bpm) in songs {
        if only.as_ref().is_some_and(|only| only != name) {
            continue;
        }
        let sheet = song(style, meter, bpm).sheet().expect("se puede tocar");
        println!("\n{name}, {bpm} negras por minuto: LUFS de cada parte y pico");
        let bar = |n| sheet.time(n, 0) as usize * 2;
        let parts = [(0, 4), (4, 12), (12, 20), (20, 28)].map(|(from, to)| bar(from)..bar(to));
        let mut mix = vec![0.0_f32; sheet.frames() as usize * 2];
        let report = |name: &str, sound: &[f32], took: f64| {
            let peak = sound.iter().fold(0.0_f32, |max, sample| max.max(sample.abs()));
            let levels: BTreeMap<usize, f64> = parts
                .iter()
                .enumerate()
                .map(|(n, range)| (n + 1, lufs(&sound[range.clone()], SAMPLE_RATE)))
                .collect();
            let shown: Vec<String> = levels
                .values()
                .map(|level| if *level < -69.0 { "    —".into() } else { format!("{level:5.1}") })
                .collect();
            println!("  {name:<11}{}   {:5.2}   {took:4.1} s", shown.join("  "), peak);
        };
        for track in Track::ALL {
            let start = Instant::now();
            let mut sound = Vec::with_capacity(mix.len());
            play(&sounds, &sheet, track, |piece, _| {
                sound.extend_from_slice(piece);
                Ok::<_, Broken>(())
            })
            .expect("suena");
            let took = start.elapsed().as_secs_f64();
            mix.iter_mut().zip(&sound).for_each(|(total, sample)| *total += sample);
            let title = format!("{track:?}").to_lowercase();
            report(&title, &sound, took);
            save(folder.as_deref(), &format!("{name}-{title}"), &sound);
        }
        report("todos", &mix, 0.0);
        save(folder.as_deref(), name, &mix);
    }
}

fn save(folder: Option<&str>, name: &str, sound: &[f32]) {
    let Some(folder) = folder else { return };
    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: SAMPLE_RATE,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let path = format!("{folder}/{name}.wav");
    let mut writer = hound::WavWriter::create(path, spec).expect("se puede guardar");
    for sample in sound {
        writer.write_sample((sample.clamp(-1.0, 1.0) * 32_767.0) as i16).expect("hay lugar");
    }
    writer.finalize().expect("se terminó de guardar");
}
