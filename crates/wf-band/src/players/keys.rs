//! El piano. La mano derecha toca los acordes cerca del centro del teclado y la izquierda la nota del bajo.
//! El pedal queda pisado hasta que cambia el acorde.

use super::{alive, drift, ending, hits, ring_out, sorted, strength, turn};
use crate::chord::near;
use crate::sampler::Strike;
use crate::score::{Meter, Sheet, Style};

const WHO: usize = 8;

/// Lo que hacen la mano derecha y la izquierda.
type Hands = [&'static [&'static str]; 2];

fn hands(meter: Meter, style: Style, strength: u8) -> Hands {
    match (meter, style, strength) {
        (Meter::Four, Style::Calm, 1) => [&["x.......o......."], &["x..............."]],
        (Meter::Four, Style::Calm, 2) => [&["x...-...o...-..."], &["x..............."]],
        (Meter::Four, Style::Calm, 3) => [&["x.o.o.o.x.o.o.o."], &["x.......o......."]],
        (Meter::Four, Style::Calm, _) => [&["X.o.x.o.X.o.x.o."], &["X.......x......."]],

        (Meter::Four, Style::Steady, 1) => [&["x.......o......."], &["x..............."]],
        (Meter::Four, Style::Steady, 2) => [&["x.....o...o....."], &["x.......o......."]],
        (Meter::Four, Style::Steady, 3) => [&["x.o.o.x.o.o.x.o."], &["x.......x......."]],
        (Meter::Four, Style::Steady, _) => [&["X..x..x.X..x..x."], &["X.......X......."]],

        (Meter::Four, Style::Driving, 1) => [&["x...o...x...o..."], &["x.......o......."]],
        (Meter::Four, Style::Driving, 2) => [&["x..o..o.x..o..o."], &["x.......x......."]],
        (Meter::Four, Style::Driving, 3) => [&["X..x..x.X..x..x."], &["X.......X......."]],
        (Meter::Four, Style::Driving, _) => [&["X.oX.oX.X.oX.oX."], &["X...x...X...x..."]],

        (Meter::Four, Style::Cumbia, 1) => [&["....o.......o..."], &["o..............."]],
        (Meter::Four, Style::Cumbia, 2) => [&["....x.......x..."], &["x..............."]],
        (Meter::Four, Style::Cumbia, _) => [&["....x.x.....x.x."], &["x.......x......."]],

        (Meter::Three, _, 1) => [&["x...o...o..."], &["x..........."]],
        (Meter::Three, _, 2) => [&["x...o...o..."], &["x..........."]],
        (Meter::Three, _, 3) => [&["x.o.o.o.o.o."], &["x..........."]],
        (Meter::Three, _, _) => [&["X.o.x.o.x.o."], &["X.......x..."]],

        (Meter::Six, _, 1) => [&["x.-.-.o.-.-."], &["x..........."]],
        (Meter::Six, _, 2) => [&["x.-.-.o.-.-."], &["x..........."]],
        (Meter::Six, _, 3) => [&["x.o.o.x.o.o."], &["x.....o....."]],
        (Meter::Six, _, _) => [&["X.o.o.X.o.o."], &["X.....X....."]],
    }
}

pub fn piano(sheet: &Sheet) -> Vec<Strike> {
    let mut strikes = Vec::new();
    let mut before = Vec::new();
    let short = sheet.meter == Meter::Four && sheet.style == Style::Cumbia;
    for (index, bar) in sheet.bars.iter().enumerate() {
        let level = strength(bar);
        let last = ending(sheet, index);
        // En lo suave casi no hay nadie más: el piano pasa adelante.
        let near_by = [1.7, 1.35, 1.1, 1.0][usize::from(bar.strength.clamp(1, 4)) - 1];
        let [right, left] = hands(sheet.meter, sheet.style, bar.strength).map(|all| turn(all, bar));
        for slot in &bar.chords {
            let Some(chord) = &slot.chord else { continue };
            let mut upper = near(&chord.essence(3), 64.0, &before);
            before.clone_from(&upper);
            // Con todo, la derecha toca también la octava.
            if let Some(&lowest) = upper.first().filter(|_| bar.strength == 4 && !short) {
                upper.push(lowest + 12);
            }
            let low = 36 + chord.bass % 12;
            let mut lower = vec![low];
            if bar.strength >= 3 || low < 40 {
                lower.push(low + 12);
            }
            let end = if last && slot.to == sheet.meter.steps() {
                ring_out(sheet)
            } else {
                sheet.time(index, slot.to) - 0.1 * sheet.step
            };
            for (hand, (drawing, notes)) in
                [(right, &upper), (left, &lower)].into_iter().enumerate()
            {
                let inside = |step: &usize| (slot.from..slot.to).contains(step);
                let mut played: Vec<(usize, f32)> =
                    hits(drawing).filter(|(step, _)| !last && inside(step)).collect();
                // Un acorde nuevo se toca aunque el dibujo no diga nada ahí. En una cumbia va a destiempo.
                let first = played.first().map(|(step, _)| *step);
                if first != Some(slot.from) && (last || (!slot.held && !(short && hand == 0))) {
                    played.insert(0, (slot.from, 0.7));
                }
                for (step, force) in played {
                    let at = sheet.time(index, step) + drift(4.0, WHO + hand, index, step, 0);
                    let until = if short && hand == 0 { at + 1.4 * sheet.step } else { end };
                    for (nth, &note) in notes.iter().enumerate() {
                        // La nota de arriba se destaca un poco, y las manos no bajan todos los dedos juntos.
                        let top = if nth + 1 == notes.len() { 1.0 } else { 0.86 };
                        let at = at + drift(3.0, WHO + hand, index, step, nth + 1);
                        strikes.push(Strike {
                            at,
                            length: (until - at).max(sheet.step * 0.5),
                            voice: 0,
                            note: f64::from(note),
                            force: alive(force * level * top, WHO + hand, index, step, nth),
                            near: near_by,
                            pan: 0.0,
                            string: Some(note),
                            other: false,
                        });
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
                    for drawing in hands(meter, style, strength).into_iter().flatten() {
                        assert_eq!(drawing.len(), meter.steps(), "{meter:?} {drawing}");
                        let known = |sign| sign == b'.' || super::super::force(sign).is_some();
                        assert!(drawing.bytes().all(known), "{drawing}");
                    }
                }
            }
        }
    }
}
