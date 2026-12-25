//! El bajo. En sus dibujos `R` es la nota del acorde, `r` la misma más suave, `5` la quinta, `8` la octava
//! y `3` la tercera. `-` la sostiene y `.` es silencio.

use super::{alive, drift, ending, sorted, strength, turn};
use crate::chord::Chord;
use crate::sampler::Strike;
use crate::score::{Meter, Sheet, Style};

const WHO: usize = 3;
/// La cuerda más grave, al aire.
const LOWEST: u8 = 28;

fn line(meter: Meter, style: Style, strength: u8) -> &'static [&'static str] {
    match (meter, style, strength) {
        // Lo más suave de una balada va sin bajo: cuando entra, se nota.
        (_, Style::Calm, 1) => &["................"],
        (Meter::Four, Style::Calm, 2) => &["R-------r-------", "R-------r-r-----"],
        (Meter::Four, Style::Calm, 3) => &["R-----r-R-------", "R-----r-R-r---5-"],
        (Meter::Four, Style::Calm, _) => &["R-----r-R-r-----", "R--r--r-R-r-r-5-"],

        (Meter::Four, Style::Steady, 1) => &["R---------------"],
        (Meter::Four, Style::Steady, 2) => &["R-----r---r-----", "R-----r---r---r-"],
        (Meter::Four, Style::Steady, 3) => &["R-----r-R-r-----", "R-----r-R-r---5-"],
        (Meter::Four, Style::Steady, _) => {
            &["R-r-r-r-R-r-r-r-", "R-r-r-r-R-r-r-r-", "R-r-r-r-R-r-r-r-", "R-r-r-r-R-r-5-8-"]
        }

        (Meter::Four, Style::Driving, 1) => &["R-------r-------"],
        (Meter::Four, Style::Driving, 2) => &["R---r---r---r---"],
        (Meter::Four, Style::Driving, 3) => {
            &["R-r-r-r-R-r-r-r-", "R-r-r-r-R-r-r-r-", "R-r-r-r-R-r-r-r-", "R-r-r-r-R-r-5-5-"]
        }
        (Meter::Four, Style::Driving, _) => {
            &["R-r-r-r-R-r-r-r-", "R-r-r-r-R-r-8-r-", "R-r-r-r-R-r-r-r-", "R-r-8-r-R-r-5-8-"]
        }

        (Meter::Four, Style::Cumbia, 1) => &["R-------....5---"],
        (Meter::Four, Style::Cumbia, 2) => &["R------.5--.8--."],
        (Meter::Four, Style::Cumbia, _) => &["R------.5--.8--.", "R------.3--.5--."],

        (Meter::Three, _, 1) => &["R-----------"],
        (Meter::Three, _, 2) => &["R-------r---", "R-----------"],
        (Meter::Three, _, 3) => &["R-----r-r---", "R-------r-5-"],
        (Meter::Three, _, _) => &["R-r-r-r-r-r-", "R-r-r-r-5-8-"],

        (Meter::Six, _, 1) => &["R-----------"],
        (Meter::Six, _, 2) => &["R-----r-----"],
        (Meter::Six, _, 3) => &["R---r-R---r-"],
        (Meter::Six, _, _) => &["R-r-r-R-r-r-", "R-r-r-R-r-5-"],
    }
}

/// La nota de cada signo, en las primeras posiciones del bajo.
fn pitch(sign: u8, chord: &Chord) -> u8 {
    let root = LOWEST + (chord.bass + 12 - LOWEST % 12) % 12;
    let step = |class: u8| (class + 12 - chord.bass) % 12;
    match sign {
        // Con otra nota en el bajo, lo que importa es esa.
        b'5' if chord.bass == chord.root => {
            let up = root + chord.fifth.map_or(0, step);
            if up > 43 {
                up - 12
            } else {
                up
            }
        }
        b'3' if chord.bass == chord.root => {
            let third = chord.tones.iter().copied().map(step).find(|step| matches!(step, 3 | 4));
            root + third.unwrap_or(0)
        }
        b'8' => root + 12,
        _ => root,
    }
}

pub fn play(sheet: &Sheet) -> Vec<Strike> {
    let mut strikes = Vec::new();
    let steps = sheet.meter.steps();
    for (index, bar) in sheet.bars.iter().enumerate() {
        let level = strength(bar);
        let last = ending(sheet, index);
        let drawing = turn(line(sheet.meter, sheet.style, bar.strength), bar).as_bytes();
        let rests = drawing.iter().all(|sign| *sign == b'.');
        if rests && !last {
            continue;
        }
        for slot in &bar.chords {
            let Some(chord) = &slot.chord else { continue };
            let mut notes: Vec<(usize, u8)> = Vec::new();
            if !last {
                let sounding = (slot.from..slot.to).map(|step| (step, drawing[step]));
                notes.extend(sounding.filter(|(_, sign)| !matches!(sign, b'-' | b'.')));
            }
            // Un acorde nuevo se marca siempre con su nota.
            if notes.first().is_none_or(|(step, _)| *step > slot.from) && (last || !slot.held) {
                notes.insert(0, (slot.from, b'R'));
            } else if let Some(first) = notes.first_mut().filter(|(step, _)| *step == slot.from) {
                first.1 = if first.1 == b'r' { b'r' } else { b'R' };
            }
            for (n, &(step, sign)) in notes.iter().enumerate() {
                let next = notes.get(n + 1).map_or(slot.to, |(next, _)| *next);
                let silence = (step + 1..next).find(|&at| !last && drawing[at] == b'.');
                let end = silence.unwrap_or(next);
                let force = if sign == b'r' { 0.72 } else { 0.86 };
                let length = if last && slot.to == steps {
                    2.0 * f64::from(crate::SAMPLE_RATE) + (end - step) as f64 * sheet.step
                } else {
                    // Entre una nota y la otra, la mano se levanta apenas.
                    ((end - step) as f64 - 0.12) * sheet.step
                };
                strikes.push(Strike {
                    at: sheet.time(index, step) + drift(3.0, WHO, index, step, 0),
                    length,
                    voice: 0,
                    note: f64::from(pitch(sign, chord)),
                    force: alive(force * level, WHO, index, step, 0),
                    near: 1.0,
                    pan: 0.0,
                    string: Some(0),
                    other: false,
                });
            }
        }
    }
    sorted(strikes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_drawing_fits_its_bar() {
        for meter in [Meter::Four, Meter::Three, Meter::Six] {
            for style in Style::ALL {
                for strength in 1..=4 {
                    for drawing in line(meter, style, strength) {
                        assert!(drawing.len() >= meter.steps(), "{meter:?} {drawing}");
                        assert!(
                            drawing.bytes().all(|sign| b"Rr583-.".contains(&sign)),
                            "{drawing}"
                        );
                        assert!(!drawing.starts_with('-'), "{drawing}");
                    }
                }
            }
        }
    }

    #[test]
    fn stays_where_a_bass_is_played() {
        for name in ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B", "G/B", "D/F#"]
        {
            let chord = Chord::parse(name).unwrap();
            for sign in *b"Rr583" {
                let note = pitch(sign, &chord);
                assert!((28..=51).contains(&note), "{name} {}: {note}", sign as char);
                let class = note % 12;
                assert!(chord.tones.contains(&class) || class == chord.bass, "{name}: {note}");
            }
            assert_eq!(pitch(b'R', &chord) % 12, chord.bass);
        }
    }
}
