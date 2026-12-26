//! Lo que se sostiene debajo de todo: el órgano y las cuerdas. Al cambiar de acorde, las notas que los dos
//! tienen en común siguen sonando.

use super::{alive, drift, ending, hits, ring_out, sorted, strength, turn};
use crate::chord::{near, Chord};
use crate::sampler::Strike;
use crate::score::{Meter, Sheet, Style};

const ORGAN: usize = 11;
const STRINGS: usize = 12;

/// Las notas de un acorde sostenido, según la fuerza. Vacío es que ahí no toca.
type Choice = fn(&Sheet, &Chord, u8, &mut Vec<u8>) -> Vec<u8>;

/// Una nota que viene sonando, y desde cuándo.
struct Held {
    note: u8,
    from: f64,
    force: f32,
}

/// Recorre los acordes de toda la canción y une las notas que siguen de uno a otro.
fn sustain(sheet: &Sheet, who: usize, choose: Choice, mut each: impl FnMut(f64, f64, u8, f32)) {
    let mut before = Vec::new();
    let mut held: Vec<Held> = Vec::new();
    let mut leave = |held: &mut Vec<Held>, wanted: &[u8], force: f32, at: f64| {
        held.retain(|one| {
            let stays = wanted.contains(&one.note) && (one.force - force).abs() < 0.01;
            if !stays {
                each(one.from, at - one.from, one.note, one.force);
            }
            stays
        });
    };
    for (index, bar) in sheet.bars.iter().enumerate() {
        for slot in &bar.chords {
            let at = sheet.time(index, slot.from);
            let level = strength(bar);
            let notes = match &slot.chord {
                Some(chord) => choose(sheet, chord, bar.strength, &mut before),
                None => Vec::new(),
            };
            leave(&mut held, &notes, level, at);
            for note in notes {
                if !held.iter().any(|one| one.note == note) {
                    let from = at + drift(6.0, who, index, slot.from, usize::from(note));
                    held.push(Held { note, from: from.max(0.0), force: level });
                }
            }
        }
    }
    let end = if ending(sheet, sheet.bars.len() - 1) {
        // El final se apaga con lo demás.
        sheet.time(sheet.bars.len(), 0) + 1.5 * f64::from(crate::SAMPLE_RATE)
    } else {
        ring_out(sheet)
    };
    leave(&mut held, &[], 0.0, end);
}

pub fn strings(sheet: &Sheet) -> Vec<Strike> {
    let mut strikes = Vec::new();
    let choose: Choice = |sheet, chord, strength, before| {
        let needed = if sheet.meter == Meter::Four {
            match sheet.style {
                Style::Calm | Style::Steady => 1,
                Style::Driving => 3,
                Style::Cumbia => 4,
            }
        } else {
            1
        };
        if strength < needed {
            return Vec::new();
        }
        let mut notes = near(&chord.essence(3), 62.0, before);
        before.clone_from(&notes);
        let Some(&lowest) = notes.first() else { return notes };
        if strength >= 3 {
            // Los chelos abajo, y arriba la misma nota una octava más aguda.
            notes.insert(0, 43 + (chord.bass + 12 - 43 % 12) % 12);
            notes.push(lowest + 12);
        }
        notes.dedup();
        notes
    };
    sustain(sheet, STRINGS, choose, |at, length, note, force| {
        for take in 0..2 {
            strikes.push(Strike {
                at,
                length,
                voice: 0,
                note: f64::from(note),
                force: alive(force, STRINGS + take, 0, at as usize, usize::from(note)),
                near: 1.0,
                pan: if take == 0 { -0.6 } else { 0.6 },
                string: None,
                other: take == 1,
            });
        }
    });
    sorted(strikes)
}

/// En una cumbia el órgano no sostiene: marca los contratiempos.
fn chops(strength: u8) -> &'static [&'static str] {
    match strength {
        1 => &["................"],
        2 => &["..o...o...o...o."],
        _ => &["..x...x...x...x.", "..x...x...x..xx."],
    }
}

pub fn organ(sheet: &Sheet) -> Vec<Strike> {
    let mut strikes = Vec::new();
    let cumbia = sheet.meter == Meter::Four && sheet.style == Style::Cumbia;
    let mut add = |at, length, note, force| {
        strikes.push(Strike {
            at,
            length,
            voice: 0,
            note: f64::from(note),
            force,
            // Un toque corto se oye menos que una nota sostenida.
            near: if cumbia { 2.2 } else { 1.0 },
            pan: 0.0,
            string: None,
            other: false,
        });
    };
    if cumbia {
        let mut before = Vec::new();
        for (index, bar) in sheet.bars.iter().enumerate() {
            let last = ending(sheet, index);
            let drawing = if last { "x..............." } else { turn(chops(bar.strength), bar) };
            for (step, force) in hits(drawing) {
                let Some(chord) = bar.at(step).and_then(|slot| slot.chord.as_ref()) else {
                    continue;
                };
                let notes = near(&chord.essence(3), 66.0, &before);
                before.clone_from(&notes);
                let at = sheet.time(index, step) + drift(3.0, ORGAN, index, step, 0);
                let length = if last { 1.2 * f64::from(crate::SAMPLE_RATE) } else { sheet.step };
                for note in notes {
                    let force = force * strength(bar);
                    add(at, length, note, alive(force, ORGAN, index, step, usize::from(note)));
                }
            }
        }
        return sorted(strikes);
    }
    let choose: Choice = |_, chord, strength, before| {
        if strength < 2 {
            return Vec::new();
        }
        let mut notes = near(&chord.essence(3), 62.0, before);
        before.clone_from(&notes);
        let Some(&lowest) = notes.first() else { return notes };
        if strength >= 3 {
            notes.insert(0, 43 + (chord.bass + 12 - 43 % 12) % 12);
        }
        if strength == 4 {
            notes.push(lowest + 12);
        }
        notes.dedup();
        notes
    };
    sustain(sheet, ORGAN, choose, add);
    sorted(strikes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::score::{Given, Part, Score};

    fn sheet(chords: &[&str], strength: u8) -> Sheet {
        let chords = chords.iter().map(|name| Given((*name).into(), 4.0)).collect();
        let score = Score {
            bpm: 100.0,
            beats_per_bar: 4,
            beat_unit: 4,
            style: Style::Steady,
            parts: vec![Part { strength, chords }],
        };
        score.sheet().unwrap()
    }

    #[test]
    fn notes_in_common_keep_sounding() {
        // Do mayor y la menor comparten dos notas.
        let sheet = sheet(&["C", "Am", "Am"], 2);
        let strikes = organ(&sheet);
        assert_eq!(strikes.len(), 4, "{strikes:?}");
        let long = strikes.iter().filter(|one| one.length > 3.0 * 16.0 * sheet.step).count();
        assert_eq!(long, 2, "{strikes:?}");
    }

    #[test]
    fn silence_is_respected() {
        let sheet = sheet(&["C", "N.C.", "C"], 3);
        let middle = sheet.time(1, 8);
        for strikes in [organ(&sheet), strings(&sheet)] {
            assert!(!strikes.is_empty());
            assert!(!strikes.iter().any(|one| one.at < middle && one.at + one.length > middle));
        }
    }
}
