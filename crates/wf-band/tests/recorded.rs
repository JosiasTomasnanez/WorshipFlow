//! Con los instrumentos de verdad, los que usa la app.

use wf_band::sounds::Sound;

mod common;
use common::recorded;

/// Qué nota se oye, buscándola cerca de la esperada.
fn heard(sound: &Sound) -> f64 {
    let side = &sound.sides[0];
    let from = sound.lead + (0.12 * sound.rate) as usize;
    let piece = &side[from..(from + (0.5 * sound.rate) as usize).min(side.len())];
    let expected = sound.rate / (440.0 * 2_f64.powf((sound.note - 69.0) / 12.0));
    let alike = |lag: f64| {
        let whole = lag as usize;
        let part = (lag - whole as f64) as f32;
        let mut sums = [0.0_f64; 3];
        for at in 0..piece.len() - whole - 1 {
            let late = piece[at + whole] + part * (piece[at + whole + 1] - piece[at + whole]);
            sums[0] += f64::from(piece[at] * late);
            sums[1] += f64::from(piece[at] * piece[at]);
            sums[2] += f64::from(late * late);
        }
        sums[0] / (sums[1] * sums[2]).sqrt()
    };
    // Con varias vueltas de la onda se mide más fino, pero también se la puede confundir con sus armónicos:
    // primero con pocas, y después con muchas y cerca.
    let most = (piece.len() as f64 / 2.0 / expected).clamp(1.0, 24.0).floor();
    let mut cents = 0.0;
    for (laps, reach) in [(4.0_f64, 60), (most, 12)] {
        let laps = laps.min(most);
        let lag = |cents: f64| expected * laps * 2_f64.powf(-cents / 1200.0);
        cents = (-10 * reach..=10 * reach)
            .map(|step| cents + f64::from(step) / 10.0)
            .max_by(|a, b| alike(lag(*a)).total_cmp(&alike(lag(*b))))
            .unwrap();
    }
    sound.note + cents / 100.0
}

#[test]
fn every_instrument_opens() {
    let sounds = recorded();
    let names: Vec<String> = sounds.names().map(String::from).collect();
    assert!(names.len() >= 35, "{names:?}");
    for name in names {
        for sound in sounds.voice(&name).unwrap() {
            let peak = sound.sides.iter().flatten().fold(0.0_f32, |max, s| max.max(s.abs()));
            assert!(peak > 0.02 && peak <= 1.2, "{name} {}: {peak}", sound.note);
            assert!(sound.gain > 0.0 && sound.gain < 30.0, "{name} {}: {}", sound.note, sound.gain);
            assert!(
                (sound.lead as f64) < 0.06 * sound.rate,
                "{name} {}: {}",
                sound.note,
                sound.lead
            );
        }
    }
}

#[test]
fn every_note_is_in_tune() {
    let sounds = recorded();
    for name in ["piano", "bass", "acoustic", "electric", "organ", "strings"] {
        for sound in sounds.voice(name).unwrap() {
            let off = 100.0 * (heard(&sound) - sound.note);
            println!("{name} {:.2}: {off:+.1}", sound.note);
            assert!(off.abs() < 12.0, "{name} {}: {off:+.1} centésimas", sound.note);
        }
    }
}
