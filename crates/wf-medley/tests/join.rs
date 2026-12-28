//! Cada pedazo tiene que caer en su cuadro, venga de donde venga.

use std::sync::Arc;

use wf_decode::{Source, StemReader};
use wf_encode::FlacWriter;
use wf_medley::{join, Joined, Piece};

const RATE: u32 = 44_100;
const SHORT: u64 = RATE as u64 / 100;
/// Con 16 bits y lugar para el doble.
const EXACT: f32 = 2.5 / 32_768.0;

fn save(samples: &[f32], channels: usize, rate: u32) -> Arc<dyn Source> {
    let frames = (samples.len() / channels) as u64;
    let mut writer = FlacWriter::new(Vec::new(), rate, channels, 16, frames).unwrap();
    writer.write(samples).unwrap();
    Arc::new(writer.finish().unwrap())
}

/// Ruido: no hay dos lugares iguales, y si algo se corre un solo cuadro se nota.
fn noise(seed: u32, frames: usize) -> Vec<f32> {
    let mut state = seed;
    let mut next = || {
        state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (state >> 8) as f32 / (1 << 24) as f32 - 0.5
    };
    (0..frames * 2).map(|_| next()).collect()
}

fn made(sources: Vec<Arc<dyn Source>>, pieces: &[Piece], frames: u64) -> (Vec<f32>, u16, Joined) {
    let (mut file, mut heard, mut told) = (Vec::new(), Vec::new(), Vec::new());
    let joined = join(sources, pieces, RATE, frames, &mut file, |out, done| {
        heard.extend_from_slice(out);
        told.push(done);
    })
    .unwrap();
    assert!(told.is_sorted() && told.last() == Some(&1.0));
    let mut reader = StemReader::open(Arc::new(file)).unwrap();
    assert!(reader.is_whole());
    assert_eq!(reader.info().frames, Some(frames));
    let mut all = vec![0.0; frames as usize * 2];
    assert_eq!(reader.read(&mut all).unwrap() as u64, frames);
    assert!(all.iter().zip(&heard).all(|(one, other)| (one - other).abs() <= EXACT));
    (all, reader.info().channels, joined)
}

fn same(out: &[f32], at: u64, source: &[f32], from: usize, frames: usize) {
    let there = &out[at as usize * 2..][..frames * 2];
    let here = &source[from * 2..][..frames * 2];
    let worst = there.iter().zip(here).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
    assert!(worst <= EXACT, "en {at} difiere {worst}");
}

#[test]
fn every_piece_lands_on_its_frame_even_going_backwards() {
    let second = RATE as usize;
    let (one, other) = (noise(1, 10 * second), noise(2, 6 * second));
    let cut = |source, at, from, until| Piece { source, at, from, until, fades: 0, gain: 1.0 };
    let pieces = [
        cut(0, 10_000, 5 * i64::from(RATE) + 77, 150_001),
        // Más atrás en el mismo archivo.
        cut(0, 150_001, 1_234, 260_007),
        cut(1, 260_007, 99_999, 330_000),
        cut(0, 330_000, 300_000, 400_000),
    ];
    let files = vec![save(&one, 2, RATE), save(&other, 2, RATE)];
    let (out, channels, joined) = made(files, &pieces, 420_000);
    assert_eq!((channels, joined.damaged), (2, false));
    for Piece { source, at, from, until, .. } in pieces {
        let whole = (until - SHORT - at) as usize;
        same(&out, at, if source == 0 { &one } else { &other }, from as usize, whole);
    }
    let silent = |range: std::ops::Range<usize>| out[range].iter().all(|x| x.abs() <= EXACT);
    assert!(silent(0..(10_000 - SHORT as usize) * 2) && silent(400_000 * 2..840_000));
}

#[test]
fn a_seam_keeps_the_loudness() {
    let long = 2 * RATE as usize;
    let files = vec![save(&noise(3, long), 2, RATE), save(&noise(4, long), 2, RATE)];
    let at = u64::from(RATE);
    let pieces = [
        Piece { source: 0, at: 0, from: 0, until: at, fades: 0, gain: 1.0 },
        Piece { source: 1, at, from: 500, until: 2 * at, fades: 0, gain: 1.0 },
    ];
    let (out, ..) = made(files, &pieces, 2 * at);
    let power = |from: u64| {
        let piece = &out[from as usize * 2..][..SHORT as usize * 2];
        piece.iter().map(|x| x * x).sum::<f32>() / piece.len() as f32
    };
    assert!((power(at - SHORT) / power(at / 2) - 1.0).abs() < 0.25);
}

#[test]
fn what_rings_is_heard_under_what_follows() {
    let long = 3 * RATE as usize;
    let (one, other) = (vec![0.5; long * 2], vec![0.25; long * 2]);
    let files = vec![save(&one, 2, RATE), save(&other, 2, RATE)];
    let second = u64::from(RATE);
    let pieces = [
        Piece { source: 0, at: 0, from: 0, until: 2 * second, fades: second, gain: 1.0 },
        Piece { source: 1, at: second, from: 0, until: 3 * second, fades: 0, gain: 1.0 },
    ];
    let (out, ..) = made(files, &pieces, 3 * second);
    let level = |seconds: f32| out[(seconds * RATE as f32) as usize * 2];
    assert!((level(0.5) - 0.5).abs() < 1e-3);
    assert!((level(1.01) - 0.75).abs() < 0.02);
    assert!((level(1.5) - (0.25 + 0.5 / 8.0)).abs() < 2e-3);
    assert!((level(2.5) - 0.25).abs() < 1e-3);
}

#[test]
fn another_sample_rate_lands_on_the_same_moment() {
    let rate = 48_000;
    let mut clicks = vec![0.0; rate as usize * 2 * 4];
    for at in [96_000 - 100, 96_000, 96_000 + 24_000] {
        clicks[at * 2..at * 2 + 2].fill(0.8);
    }
    let pieces =
        [Piece { source: 0, at: 30_000, from: 96_000, until: 90_000, fades: 0, gain: 1.0 }];
    let (out, ..) = made(vec![save(&clicks, 2, rate)], &pieces, 100_000);
    let loudest = |from: usize, to: usize| {
        (from..to).max_by(|&a, &b| out[a * 2].abs().total_cmp(&out[b * 2].abs())).unwrap()
    };
    assert_eq!(loudest(29_990, 31_000), 30_000);
    assert_eq!(loudest(40_000, 80_000), 30_000 + 22_050);
}

#[test]
fn what_cannot_be_read_is_silence_of_the_same_length() {
    let good = noise(5, 2 * RATE as usize);
    let files: Vec<Arc<dyn Source>> =
        vec![Arc::new(b"nada de esto es una pista".to_vec()), save(&good, 2, RATE)];
    let second = u64::from(RATE);
    let pieces = [
        Piece { source: 0, at: 0, from: 0, until: second, fades: 0, gain: 1.0 },
        Piece { source: 1, at: second, from: 100, until: 2 * second, fades: 0, gain: 1.0 },
        // Más allá del final, y una que no existe.
        Piece { source: 1, at: 2 * second, from: 80_000, until: 3 * second, fades: 0, gain: 1.0 },
        Piece { source: 7, at: 3 * second, from: 0, until: 4 * second, fades: 0, gain: 1.0 },
    ];
    let (out, _, joined) = made(files, &pieces, 4 * second);
    assert!(joined.damaged);
    same(&out, second, &good, 100, (second - SHORT) as usize);
    assert!(out[3 * RATE as usize * 2..].iter().all(|x| x.abs() <= EXACT));
}

#[test]
fn one_channel_stays_one_channel() {
    let mono: Vec<f32> = noise(6, RATE as usize).into_iter().step_by(2).collect();
    let pieces = [Piece { source: 0, at: 0, from: -1000, until: 20_000, fades: 0, gain: 1.0 }];
    let (out, channels, joined) = made(vec![save(&mono, 1, RATE)], &pieces, 20_000);
    assert_eq!((channels, joined.damaged), (1, false));
    let both: Vec<f32> = mono.iter().flat_map(|&x| [x, x]).collect();
    same(&out, 1000, &both, 0, 19_000 - SHORT as usize);
    assert!(out[..2000 - 2].iter().all(|x| x.abs() <= EXACT));
}

#[test]
fn a_louder_song_can_be_brought_down_and_a_softer_one_up() {
    let second = u64::from(RATE);
    let files = vec![save(&vec![0.9; 2 * RATE as usize], 2, RATE)];
    let pieces = [
        Piece { source: 0, at: 0, from: 0, until: second / 2, fades: 0, gain: 0.5 },
        Piece { source: 0, at: second / 2, from: 0, until: second, fades: 0, gain: 2.0 },
    ];
    let (out, ..) = made(files, &pieces, second);
    assert!((out[RATE as usize / 4 * 2] - 0.45).abs() < 1e-3);
    // Pasa de lo que entra en un archivo común, y no se corta.
    assert!((out[RATE as usize * 3 / 4 * 2] - 1.8).abs() < 1e-3);
}
