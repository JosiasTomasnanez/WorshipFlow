//! La percusión: shaker y pandereta, o el güiro y las congas de una cumbia.

use super::{alive, chance, drift, ending, hits, sorted, strength, turn};
use crate::sampler::Strike;
use crate::score::{Meter, Sheet, Style};

const WHO: usize = 2;

pub const PIECES: [&str; 13] = [
    "shaker",
    "tambourine",
    "clap",
    "guiroLong",
    "guiroShort",
    "cowbell",
    "conga",
    "congaLow",
    "congaSlap",
    "bongo",
    "bongoLow",
    "timbale",
    "timbaleLow",
];
const SHAKER: usize = 0;
const TAMBOURINE: usize = 1;
const CLAP: usize = 2;
const GUIRO_LONG: usize = 3;
const GUIRO_SHORT: usize = 4;
const COWBELL: usize = 5;
const CONGA: usize = 6;
const CONGA_LOW: usize = 7;
const CONGA_SLAP: usize = 8;
const BONGO: usize = 9;
const BONGO_LOW: usize = 10;
const TIMBALE: usize = 11;
const TIMBALE_LOW: usize = 12;

const PANS: [f32; 13] = [-0.4, 0.45, 0.0, 0.5, 0.5, -0.3, -0.35, -0.5, -0.35, 0.2, 0.3, -0.1, -0.2];

type Lane = (usize, &'static [&'static str]);

fn groove(meter: Meter, style: Style, strength: u8) -> &'static [Lane] {
    match (meter, style, strength) {
        (Meter::Four, Style::Calm, 1) => &[],
        (Meter::Four, Style::Calm, 2) => &[(SHAKER, &["o.-.o.-.o.-.o.-."])],
        (Meter::Four, Style::Calm, 3) => &[(SHAKER, &["x-o-x-o-x-o-x-o-"])],
        (Meter::Four, Style::Calm, _) => {
            &[(SHAKER, &["x-o-x-o-x-o-x-o-"]), (TAMBOURINE, &["....x.......x..."])]
        }

        (Meter::Four, Style::Steady, 1) => &[(SHAKER, &["o.-.o.-.o.-.o.-."])],
        (Meter::Four, Style::Steady, 2) => &[(SHAKER, &["x-o-x-o-x-o-x-o-"])],
        (Meter::Four, Style::Steady, 3) => {
            &[(SHAKER, &["x-o-x-o-x-o-x-o-"]), (TAMBOURINE, &["....x.......x..."])]
        }
        (Meter::Four, Style::Steady, _) => {
            &[(SHAKER, &["x-o-x-o-x-o-x-o-"]), (TAMBOURINE, &["-.-.X.-.-.-.X.-."])]
        }

        (Meter::Four, Style::Driving, 1) => &[(SHAKER, &["o.-.o.-.o.-.o.-."])],
        (Meter::Four, Style::Driving, 2) => {
            &[(SHAKER, &["x-o-x-o-x-o-x-o-"]), (TAMBOURINE, &["....x.......x..."])]
        }
        (Meter::Four, Style::Driving, 3) => {
            &[(TAMBOURINE, &["o.o.X.o.o.o.X.o."]), (CLAP, &["....x.......x..."])]
        }
        (Meter::Four, Style::Driving, _) => {
            &[(TAMBOURINE, &["o-o-X-o-o-o-X-o-"]), (CLAP, &["....X.......X..."])]
        }

        (Meter::Four, Style::Cumbia, 1) => &[
            (GUIRO_LONG, &["x.......x......."]),
            (GUIRO_SHORT, &["....o.o.....o.o."]),
            (CONGA_SLAP, &["....o.......o..."]),
        ],
        (Meter::Four, Style::Cumbia, 2) => &[
            (GUIRO_LONG, &["x.......x......."]),
            (GUIRO_SHORT, &["....x.x.....x.x."]),
            (CONGA_SLAP, &["....x.......x..."]),
            (CONGA, &["......o.......oo"]),
        ],
        (Meter::Four, Style::Cumbia, 3) => &[
            (GUIRO_LONG, &["X.......X......."]),
            (GUIRO_SHORT, &["....x.x.....x.x."]),
            (CONGA_SLAP, &["....x.......x..."]),
            (CONGA, &["......x.......xx"]),
            (CONGA_LOW, &["..........o.....", "..o.......o....."]),
            (COWBELL, &["x...o...x...o..."]),
        ],
        (Meter::Four, Style::Cumbia, _) => &[
            (GUIRO_LONG, &["X.......X......."]),
            (GUIRO_SHORT, &["....x.x.....x.x."]),
            (CONGA_SLAP, &["....X.......X..."]),
            (CONGA, &["......x.......xx"]),
            (CONGA_LOW, &["..o.......o....."]),
            (COWBELL, &["X.o.x.o.X.o.x.o."]),
            (BONGO, &["..o.o.o...o.o.o.", "..o.o.o...o.ooo."]),
            (BONGO_LOW, &["......-.......o."]),
            (
                TIMBALE,
                &["................", "................", "................", "..........x.x.xx"],
            ),
            (
                TIMBALE_LOW,
                &["................", "................", "................", "...........x.x.."],
            ),
        ],

        (Meter::Three, _, 1) => &[],
        (Meter::Three, _, 2) => &[(SHAKER, &["o.-.o.-.o.-."])],
        (Meter::Three, _, 3) => &[(SHAKER, &["x-o-x-o-x-o-"])],
        (Meter::Three, _, _) => {
            &[(SHAKER, &["x-o-x-o-x-o-"]), (TAMBOURINE, &["............", "X..........."])]
        }

        (Meter::Six, _, 1) => &[],
        (Meter::Six, _, 2) => &[(SHAKER, &["o.-.-.o.-.-."])],
        (Meter::Six, _, 3) => &[(SHAKER, &["x-o-o-x-o-o-"])],
        (Meter::Six, _, _) => &[(SHAKER, &["x-o-o-x-o-o-"]), (TAMBOURINE, &["......X....."])],
    }
}

pub fn play(sheet: &Sheet) -> Vec<Strike> {
    let mut strikes = Vec::new();
    let steps = sheet.meter.steps();
    for (index, bar) in sheet.bars.iter().enumerate() {
        if ending(sheet, index) {
            continue;
        }
        let level = strength(bar);
        // Antes de una parte más suave se deja de tocar un poco antes, como la batería.
        let softer = bar.after.is_some_and(|after| after < bar.strength);
        let stop = if softer { steps / 2 + 1 } else { steps };
        for (piece, drawings) in groove(sheet.meter, sheet.style, bar.strength) {
            for (step, force) in hits(turn(drawings, bar)).filter(|(step, _)| *step < stop) {
                strikes.push(Strike {
                    at: sheet.time(index, step) + drift(4.0, WHO, index, step, *piece),
                    length: 8.0 * sheet.step,
                    voice: *piece,
                    note: 60.0 + 0.2 * chance(WHO, index, step, *piece + 100),
                    force: alive(force * level, WHO, index, step, *piece),
                    near: 1.0,
                    pan: PANS[*piece],
                    // Un raspado del güiro corta al anterior.
                    string: matches!(*piece, GUIRO_LONG | GUIRO_SHORT).then_some(0),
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
                    for (_, drawings) in groove(meter, style, strength) {
                        for drawing in *drawings {
                            assert_eq!(drawing.len(), meter.steps(), "{meter:?} {drawing}");
                            let known = |sign| sign == b'.' || super::super::force(sign).is_some();
                            assert!(drawing.bytes().all(known), "{drawing}");
                        }
                    }
                }
            }
        }
    }
}
