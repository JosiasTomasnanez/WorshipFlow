//! Las guitarras.
//!
//! La acústica rasguea o puntea. En sus dibujos `D` y `d` van hacia abajo, fuerte y suave, y `U` y `u`
//! hacia arriba. Los números son cuerdas, de la más aguda (1) a la cuarta, y `B` es la más grave que suena.
//!
//! La eléctrica arpegia: los números son las notas del acorde, de grave a aguda, y `C` y `c` todas juntas.

use super::{alive, chance, drift, ending, ring_out, sorted, strength, turn};
use crate::chord::{near, on_guitar};
use crate::sampler::Strike;
use crate::score::{Meter, Sheet, Style};
use crate::SAMPLE_RATE;

const ACOUSTIC: usize = 4;
const ELECTRIC: usize = 6;

fn frames(seconds: f64) -> f64 {
    seconds * f64::from(SAMPLE_RATE)
}

/// Más lento que esto, en segundos por semicorchea, la mano va y viene al doble.
const SLOW: f64 = 0.17;

fn strums(meter: Meter, style: Style, strength: u8, slow: bool) -> &'static [&'static str] {
    match (meter, style, strength, slow) {
        (Meter::Four, Style::Cumbia, 1, _) => &["....d.......d..."],
        (Meter::Four, Style::Cumbia, 2, _) => &["....D.......D..."],
        (Meter::Four, Style::Cumbia, _, _) => &["....D.u.....D.u.", "..u.D.u...u.D.u."],

        (Meter::Four, Style::Calm | Style::Steady, 1, _) => &["B.3.2.1.4.3.2.3."],
        (Meter::Four, Style::Calm, 2, _) => &["B.3.2.1.4.3.2.3.", "B.3.2.1.4.3.2.1."],
        (Meter::Four, Style::Driving, 1, _) => &["D.......d......."],
        (Meter::Four, _, 2, true) => &["D...d.d.D...d.du"],
        (Meter::Four, _, 2, false) => &["D...D.u...u.D.u."],
        (Meter::Four, _, 3, true) => &["D.du.udud.du.udu", "D.du.udud.duDudu"],
        (Meter::Four, _, 3, false) => &["D.u.D.u.d.u.D.u."],
        (Meter::Four, _, _, true) => &["D.duDudud.duDudu"],
        (Meter::Four, _, _, false) => &["D.u.D.u.D.u.D.u."],

        (Meter::Three | Meter::Six, _, 1, _) => &["B.3.2.1.2.3."],
        (Meter::Three, Style::Calm, 2, _) => &["B.3.2.1.2.3."],
        (Meter::Three, _, 2, _) => &["D...d.u.d.u."],
        (Meter::Three, _, 3, true) => &["D...d.duD.du"],
        (Meter::Three, _, 3, false) => &["D...D.u.D.u."],
        (Meter::Three, _, _, true) => &["D.duD.duD.du"],
        (Meter::Three, _, _, false) => &["D.u.D.u.D.u."],

        (Meter::Six, Style::Calm, 2, _) => &["B.3.2.1.2.3."],
        (Meter::Six, _, 2, _) => &["D.....D...d."],
        (Meter::Six, _, 3, true) => &["D...d.D.dud."],
        (Meter::Six, _, 3, false) => &["D...d.D.d.d."],
        (Meter::Six, _, _, true) => &["D.dud.D.dudu"],
        (Meter::Six, _, _, false) => &["D.d.d.D.d.d."],
    }
}

pub fn acoustic(sheet: &Sheet) -> Vec<Strike> {
    let mut strikes = Vec::new();
    let slow = sheet.step > frames(SLOW);
    let short = sheet.meter == Meter::Four && sheet.style == Style::Cumbia;
    for (index, bar) in sheet.bars.iter().enumerate() {
        let level = strength(bar);
        let last = ending(sheet, index);
        let drawing = turn(strums(sheet.meter, sheet.style, bar.strength, slow), bar).as_bytes();
        // Después de un compás de punteo no se rasguea para marcar el cambio, y al revés tampoco.
        let picks = drawing.iter().any(u8::is_ascii_digit);
        for slot in &bar.chords {
            let Some(chord) = &slot.chord else { continue };
            let strings = on_guitar(chord);
            let low = strings.iter().position(Option::is_some).unwrap_or(0);
            let mut signs: Vec<(usize, u8)> = (slot.from..slot.to)
                .map(|step| (step, drawing[step]))
                .filter(|(_, sign)| *sign != b'.' && !last)
                .collect();
            if signs.first().is_none_or(|(step, _)| *step > slot.from)
                && (last || !slot.held)
                && !short
                || last
            {
                signs.insert(0, (slot.from, if picks && !last { b'B' } else { b'D' }));
            }
            let release = if last && slot.to == sheet.meter.steps() {
                ring_out(sheet)
            } else {
                sheet.time(index, slot.to)
            };
            for (step, sign) in signs {
                // Dos personas tocando lo mismo, una de cada lado.
                for take in 0..2 {
                    let at = sheet.time(index, step) + drift(5.0, ACOUSTIC + take, index, step, 0);
                    let mut pluck = |string: usize, late: f64, force: f32| {
                        let Some(note) = strings[string] else { return };
                        let at = at + frames(late);
                        let until = if short { at + 1.3 * sheet.step } else { release };
                        strikes.push(Strike {
                            at,
                            length: (until - at).max(frames(0.03)),
                            voice: 0,
                            note: f64::from(note) + 0.02 * chance(ACOUSTIC, index, step, string),
                            force: alive(force * level, ACOUSTIC + take, index, step, string),
                            // Una cuerda sola se oye mucho menos que seis.
                            near: if picks { 2.0 } else { 1.0 },
                            pan: if take == 0 { -0.62 } else { 0.62 },
                            string: Some((take * 8 + string) as u8),
                            other: take == 1,
                        });
                    };
                    // Entre la primera cuerda y la última pasan unos milisegundos. Despacio, más.
                    let gap =
                        0.007 + 0.006 * f64::from(1.0 - level) + if last { 0.012 } else { 0.0 };
                    match sign {
                        b'D' | b'd' => {
                            let force = if sign == b'D' { 0.8 } else { 0.56 };
                            // Lo suave roza menos cuerdas graves.
                            let from = if sign == b'D' { low } else { low.max(2) };
                            for string in from..6 {
                                pluck(string, gap * (string - from) as f64, force);
                            }
                        }
                        b'U' | b'u' => {
                            let force = if sign == b'U' { 0.68 } else { 0.5 };
                            for string in (2..6).rev() {
                                let nth = 5 - string;
                                pluck(string, gap * nth as f64, force * (1.0 - 0.12 * nth as f32));
                            }
                        }
                        b'B' => pluck(low, 0.0, 0.8),
                        digit => {
                            let string = 6 - usize::from(digit - b'0');
                            let string = (string..6).find(|&n| strings[n].is_some()).unwrap_or(5);
                            pluck(string, 0.0, 0.62);
                        }
                    }
                }
            }
        }
    }
    sorted(strikes)
}

fn picks(meter: Meter, style: Style, strength: u8) -> &'static [&'static str] {
    match (meter, style, strength) {
        (Meter::Four, Style::Cumbia, 1) => &["................"],
        (Meter::Four, Style::Cumbia, 2) => &["....c.......c..."],
        (Meter::Four, Style::Cumbia, _) => &["....C.c.....C.c."],
        (_, _, 1) => &["................"],

        (Meter::Four, Style::Calm, 2) => &["1.......3.......", "2.......3......."],
        (Meter::Four, Style::Calm, 3) => &["1.2.3.2.4.3.2.3."],
        (Meter::Four, Style::Calm, _) => &["C.......C......."],
        (Meter::Four, Style::Steady, 2) => &["1...3...2...3..."],
        (Meter::Four, Style::Steady, 3) => &["1.3.2.3.4.3.2.3."],
        (Meter::Four, Style::Steady, _) => &["C.....c.C.c.....", "C.....c.C.c...c."],
        (Meter::Four, Style::Driving, 2) => &["1.1.1.1.1.1.1.1."],
        (Meter::Four, Style::Driving, 3) => &["1.3.2.3.1.3.2.3.", "1.3.2.3.4.3.2.3."],
        (Meter::Four, Style::Driving, _) => &["C..c..c.C..c..c."],

        (Meter::Three, _, 2) => &["1...3...2..."],
        (Meter::Three, _, 3) => &["1.3.2.3.4.3."],
        (Meter::Three, _, _) => &["C.......c..."],
        (Meter::Six, _, 2) => &["1...2.3...2."],
        (Meter::Six, _, 3) => &["1.2.3.4.3.2."],
        (Meter::Six, _, _) => &["C.....C...c."],
    }
}

pub fn electric(sheet: &Sheet) -> Vec<Strike> {
    let mut strikes = Vec::new();
    let mut before = Vec::new();
    let cumbia = sheet.meter == Meter::Four && sheet.style == Style::Cumbia;
    for (index, bar) in sheet.bars.iter().enumerate() {
        let level = strength(bar);
        let last = ending(sheet, index);
        let drawing = turn(picks(sheet.meter, sheet.style, bar.strength), bar).as_bytes();
        let muted = drawing.iter().filter(|sign| **sign == b'1').count() > 4;
        for slot in &bar.chords {
            let Some(chord) = &slot.chord else { continue };
            let mut notes = near(&chord.essence(3), 65.0, &before);
            before.clone_from(&notes);
            if let Some(&lowest) = notes.first() {
                notes.push(lowest + 12);
            }
            let mut signs: Vec<(usize, u8)> = (slot.from..slot.to)
                .map(|step| (step, drawing[step]))
                .filter(|(_, sign)| *sign != b'.' && !last)
                .collect();
            if last && bar.strength > 1 {
                signs.push((slot.from, b'C'));
            }
            let end = if last && slot.to == sheet.meter.steps() {
                ring_out(sheet)
            } else {
                sheet.time(index, slot.to)
            };
            for (step, sign) in signs {
                let at = sheet.time(index, step) + drift(4.0, ELECTRIC, index, step, 0);
                let until = if muted || cumbia { at + 1.2 * sheet.step } else { end };
                let mut pluck = |nth: usize, late: f64, force: f32| {
                    let at = at + frames(late);
                    strikes.push(Strike {
                        at,
                        length: (until - at).max(frames(0.03)),
                        voice: 0,
                        note: f64::from(notes[nth]),
                        force: alive(force * level, ELECTRIC, index, step, nth),
                        near: 1.0,
                        pan: 0.0,
                        string: Some(nth as u8),
                        other: false,
                    });
                };
                match sign {
                    b'C' | b'c' => {
                        let force = if sign == b'C' { 0.85 } else { 0.62 };
                        (0..notes.len()).for_each(|nth| pluck(nth, 0.006 * nth as f64, force));
                    }
                    digit => {
                        let nth = usize::from(digit - b'1').min(notes.len() - 1);
                        pluck(nth, 0.0, 0.8);
                    }
                }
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
                    let both = [true, false].map(|slow| strums(meter, style, strength, slow));
                    for drawing in both.into_iter().flatten() {
                        assert_eq!(drawing.len(), meter.steps(), "{meter:?} {drawing}");
                        assert!(
                            drawing.bytes().all(|sign| b"DdUuB1234.".contains(&sign)),
                            "{drawing}"
                        );
                        // La mano baja en los tiempos y sube entre ellos.
                        for (step, sign) in drawing.bytes().enumerate() {
                            let up = matches!(sign, b'U' | b'u');
                            assert!(!up || step % 4 != 0, "{drawing}: sube en {step}");
                            assert!(!matches!(sign, b'D' | b'd') || step % 2 == 0, "{drawing}");
                        }
                    }
                    for drawing in picks(meter, style, strength) {
                        assert!(drawing.len() >= meter.steps(), "{meter:?} {drawing}");
                        assert!(
                            drawing.bytes().all(|sign| b"Cc1234.".contains(&sign)),
                            "{drawing}"
                        );
                    }
                }
            }
        }
    }
}
