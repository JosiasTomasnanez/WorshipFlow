//! La batería: un ritmo por estilo y fuerza, un redoble al pasar de parte y el platillo cuando entra la
//! que sigue.

use super::{alive, drift, ending, hits, ring_out, sorted, strength, turn};
use crate::sampler::Strike;
use crate::score::{Bar, Meter, Sheet, Style};

const WHO: usize = 1;

/// Las piezas, en el orden en que se las busca en el paquete.
pub const PIECES: [&str; 16] = [
    "kick",
    "kickSoft",
    "snare",
    "snareLoud",
    "rim",
    "hat",
    "hatOpen",
    "hatFoot",
    "crash",
    "crashOther",
    "ride",
    "bell",
    "tomHigh",
    "tomMid",
    "tomLow",
    "tomFloor",
];
const KICK: usize = 0;
const KICK_SOFT: usize = 1;
const SNARE: usize = 2;
const SNARE_LOUD: usize = 3;
const RIM: usize = 4;
const HAT: usize = 5;
const HAT_OPEN: usize = 6;
const HAT_FOOT: usize = 7;
const CRASH: usize = 8;
const CRASH_OTHER: usize = 9;
const RIDE: usize = 10;
const BELL: usize = 11;
const TOM_HIGH: usize = 12;
const TOM_MID: usize = 13;
const TOM_LOW: usize = 14;
const TOM_FLOOR: usize = 15;

/// Dónde está cada pieza, como la ve quien escucha.
const PANS: [f32; 16] =
    [0.0, 0.0, 0.05, 0.05, 0.08, 0.32, 0.32, 0.3, -0.45, 0.5, 0.42, 0.42, 0.22, 0.02, -0.18, -0.34];

/// Una pieza y lo que hace en cada compás de la frase.
type Lane = (usize, &'static [&'static str]);

fn groove(meter: Meter, style: Style, strength: u8) -> &'static [Lane] {
    match (meter, style, strength) {
        (Meter::Four, Style::Calm, 1) => &[],
        (Meter::Four, Style::Calm, 2) => &[
            (KICK_SOFT, &["x.......x.......", "x.......x.o....."]),
            (RIM, &["....x.......x..."]),
            (HAT, &["o.-.o.-.o.-.o.-."]),
        ],
        (Meter::Four, Style::Calm, 3) => &[
            (KICK, &["x.....o.x.......", "x.....o.x.x....."]),
            (SNARE, &["....x.......x..."]),
            (
                HAT,
                &["x.o.x.o.x.o.x.o.", "x.o.x.o.x.o.x.o.", "x.o.x.o.x.o.x.o.", "x.o.x.o.x.o.x..."],
            ),
            (
                HAT_OPEN,
                &["................", "................", "................", "..............o."],
            ),
        ],
        (Meter::Four, Style::Calm, _) => &[
            (KICK, &["X.....x.X.x.....", "X..x..x.X.x...x."]),
            (SNARE_LOUD, &["....X.......X..."]),
            (RIDE, &["x.o.x.o.x.o.x.o."]),
            (HAT_FOOT, &["....o.......o..."]),
        ],

        (Meter::Four, Style::Steady, 1) => {
            &[(KICK_SOFT, &["o.......o......."]), (HAT, &["-.-.-.-.-.-.-.-."])]
        }
        (Meter::Four, Style::Steady, 2) => &[
            (KICK, &["x.....o...x.....", "x.....o...x...o."]),
            (RIM, &["....x.......x..."]),
            (HAT, &["x.-.o.-.x.-.o.-."]),
        ],
        (Meter::Four, Style::Steady, 3) => &[
            (
                KICK,
                &["x.....x.x.x.....", "x.....x.x.x.....", "x.....x.x.x.....", "x..x..x.x.x....."],
            ),
            (SNARE, &["....X..-.-..X...", "....X..-.-..X..-"]),
            (
                HAT,
                &["x.o.x.o.x.o.x.o.", "x.o.x.o.x.o.x...", "x.o.x.o.x.o.x.o.", "x.o.x.o.x.o.x..."],
            ),
            (HAT_OPEN, &["................", "..............o."]),
        ],
        (Meter::Four, Style::Steady, _) => &[
            (KICK, &["X..x..x.X.x.....", "X..x..x.X.x...x."]),
            (SNARE_LOUD, &["....X.......X..."]),
            (RIDE, &["x.o.x.o.x.o.x.o."]),
            (BELL, &["-...-...-...-..."]),
            (HAT_FOOT, &["....o.......o..."]),
        ],

        (Meter::Four, Style::Driving, 1) => {
            &[(KICK_SOFT, &["x...x...x...x..."]), (HAT, &["..o...o...o...o."])]
        }
        (Meter::Four, Style::Driving, 2) => &[
            (KICK, &["x...o...x...o..."]),
            (RIM, &["....x.......x..."]),
            (HAT, &["-.x.-.x.-.x.-.x."]),
        ],
        (Meter::Four, Style::Driving, 3) => &[
            (KICK, &["X...x...X...x...", "X...x...X.x.x..."]),
            (SNARE, &["....X.......X..."]),
            (HAT, &["o.x.o.x.o.x.o.x.", "o.x.o.x.o.x.o..."]),
            (HAT_OPEN, &["................", "..............x."]),
        ],
        (Meter::Four, Style::Driving, _) => &[
            (KICK, &["X...x...X.x.x...", "X...x.x.X.x.x.x."]),
            (SNARE_LOUD, &["....X.......X..."]),
            (HAT_OPEN, &["..x...x...x...x."]),
            (RIDE, &["x...x...x...x..."]),
        ],

        (Meter::Four, Style::Cumbia, 1) => &[(KICK_SOFT, &["o.......o......."])],
        (Meter::Four, Style::Cumbia, 2) => {
            &[(KICK, &["x.......x......."]), (RIM, &["....x.......x..."])]
        }
        (Meter::Four, Style::Cumbia, 3) => &[
            (KICK, &["X...o...X...o..."]),
            (SNARE, &["....x.......x...", "....x.......x..x"]),
            (HAT, &["..x...x...x...x."]),
        ],
        (Meter::Four, Style::Cumbia, _) => &[
            (KICK, &["X...x...X...x..."]),
            (SNARE_LOUD, &["....X.......X...", "....X.......X.x."]),
            (HAT_OPEN, &["..x...x...x...x."]),
        ],

        // En tres se cuenta de a dos compases: el golpe fuerte cae al empezar el segundo.
        (Meter::Three, _, 1) => {
            &[(KICK_SOFT, &["o...........", "............"]), (HAT, &["-...-...-..."])]
        }
        (Meter::Three, _, 2) => &[
            (KICK, &["x...........", "........o..."]),
            (RIM, &["............", "x..........."]),
            (HAT, &["o.-.o.-.o.-."]),
        ],
        (Meter::Three, _, 3) => &[
            (KICK, &["x.......x...", "........x.o."]),
            (SNARE, &["............", "X..........."]),
            (HAT, &["x.o.x.o.x.o."]),
        ],
        (Meter::Three, _, _) => &[
            (KICK, &["X...x...x...", "....x...x.x."]),
            (SNARE_LOUD, &["............", "X..........."]),
            (RIDE, &["x.o.x.o.x.o."]),
        ],

        (Meter::Six, _, 1) => &[(KICK_SOFT, &["o..........."]), (HAT, &["-.-.-.-.-.-."])],
        (Meter::Six, _, 2) => {
            &[(KICK, &["x.........o."]), (RIM, &["......x....."]), (HAT, &["o.-.-.o.-.-."])]
        }
        (Meter::Six, _, 3) => &[
            (KICK, &["x.........x.", "x...o.....x."]),
            (SNARE, &["......X....."]),
            (HAT, &["x.o.o.x.o.o."]),
        ],
        (Meter::Six, _, _) => &[
            (KICK, &["X...x.....x.", "X...x...x.x."]),
            (SNARE_LOUD, &["......X....."]),
            (RIDE, &["x.o.o.x.o.o."]),
        ],
    }
}

/// Lo que se toca para avisar que viene otra parte: desde qué semicorchea reemplaza al ritmo, y qué.
type Fill = (usize, &'static [(usize, &'static str)]);

/// Para pasar entre partes suaves.
fn small(meter: Meter) -> &'static [Fill] {
    match meter {
        Meter::Four => &[
            (14, &[(HAT_OPEN, "..............o.")]),
            (12, &[(RIM, "............x.o."), (KICK_SOFT, "..............o.")]),
        ],
        Meter::Three => &[(8, &[(RIM, "........o.o.")]), (10, &[(HAT_OPEN, "..........o.")])],
        Meter::Six => &[(10, &[(HAT_OPEN, "..........o.")]), (8, &[(RIM, "........o.o.")])],
    }
}

/// Para pasar entre partes con fuerza.
fn big(meter: Meter) -> &'static [Fill] {
    match meter {
        Meter::Four => &[
            (12, &[(SNARE, "............xoxX"), (KICK, "............x...")]),
            (
                8,
                &[
                    (SNARE, "........X.x....."),
                    (TOM_HIGH, "...........xx..."),
                    (TOM_MID, ".............x.."),
                    (TOM_FLOOR, "..............XX"),
                    (KICK, "........x...x..."),
                ],
            ),
            (
                12,
                &[
                    (SNARE, "............X..."),
                    (TOM_MID, ".............x.."),
                    (TOM_FLOOR, "..............xX"),
                    (KICK, "............x..."),
                ],
            ),
            (
                8,
                &[
                    (TOM_HIGH, "........xx......"),
                    (TOM_LOW, "..........xx...."),
                    (TOM_FLOOR, "............X.X."),
                    (KICK, "........x...x..."),
                ],
            ),
        ],
        Meter::Three => &[
            (8, &[(SNARE, "........X.xX"), (KICK, "........x...")]),
            (
                4,
                &[
                    (SNARE, "....X.x....."),
                    (TOM_MID, "........x.x."),
                    (TOM_FLOOR, "..........xX"),
                    (KICK, "....x...x..."),
                ],
            ),
        ],
        Meter::Six => &[
            (
                6,
                &[
                    (SNARE, "......X.x..."),
                    (TOM_MID, ".........xx."),
                    (TOM_FLOOR, "...........X"),
                    (KICK, "......x....."),
                ],
            ),
            (8, &[(SNARE, "........xoxX"), (KICK, "........x...")]),
        ],
    }
}

/// Un compás entero que va creciendo, para llegar a una parte mucho más fuerte.
fn rise(meter: Meter) -> &'static [(usize, &'static str)] {
    match meter {
        Meter::Four => &[
            (SNARE, "x.x.x.x.x.x.xxxx"),
            (TOM_FLOOR, "x.x.x.x.x.x.x.x."),
            (KICK, "x...x...x...x..."),
        ],
        Meter::Three => {
            &[(SNARE, "x.x.x.x.xxxx"), (TOM_FLOOR, "x.x.x.x.x.x."), (KICK, "x...x...x...")]
        }
        Meter::Six => {
            &[(SNARE, "x.x.x.x.xxxx"), (TOM_FLOOR, "x.x.x.x.x.x."), (KICK, "x.....x.....")]
        }
    }
}

/// Qué se toca en un compás.
enum Bridge {
    /// El ritmo hasta el final.
    None,
    Fill(Fill),
    Rise,
    /// La que sigue es más suave: se deja de tocar un poco antes, para que se note.
    Stop,
}

fn bridge(meter: Meter, index: usize, bar: &Bar) -> Bridge {
    let Some(after) = bar.after else { return Bridge::None };
    let now = bar.strength;
    let one_of = |fills: &'static [Fill]| Bridge::Fill(fills[index % fills.len()]);
    match (now, after) {
        // Sin batería todavía: que la próxima entre sola.
        (1, 1) => Bridge::None,
        _ if after < now => Bridge::Stop,
        _ if after >= now + 2 || (after == 4 && now < 4) => Bridge::Rise,
        (_, 3 | 4) => one_of(big(meter)),
        _ => one_of(small(meter)),
    }
}

pub fn play(sheet: &Sheet) -> Vec<Strike> {
    let mut strikes = Vec::new();
    let steps = sheet.meter.steps();
    for (index, bar) in sheet.bars.iter().enumerate() {
        let level = strength(bar);
        let mut hit = |piece: usize, step: usize, force: f32, length: f64| {
            strikes.push(Strike {
                at: sheet.time(index, step) + drift(2.5, WHO, index, step, piece),
                length,
                voice: piece,
                note: 60.0 + 0.12 * super::chance(WHO, index, step, piece + 100),
                force: alive(force, WHO, index, step, piece),
                near: 1.0,
                pan: PANS[piece],
                // El pie que cierra el platillo corta al que estaba abierto.
                string: matches!(piece, HAT | HAT_OPEN | HAT_FOOT).then_some(0),
                other: false,
            });
        };
        let long = 20.0 * sheet.step;
        if ending(sheet, index) {
            let kick = if bar.strength > 1 { KICK } else { KICK_SOFT };
            for slot in &bar.chords {
                hit(kick, slot.from, 0.9 * level, long);
                let (cymbal, force) = if bar.strength > 2 { (CRASH, 0.9) } else { (RIDE, 0.7) };
                if slot.to == steps {
                    hit(cymbal, slot.from, force * level, ring_out(sheet));
                }
            }
            continue;
        }
        // Lo fuerte se anuncia con un platillo, y también cada vez que vuelve a empezar.
        if bar.first() && bar.strength >= 3 && (index > 0 || bar.strength == 4) {
            let cymbal = if index % 2 == 0 { CRASH } else { CRASH_OTHER };
            hit(cymbal, 0, 0.95 * level, 64.0 * sheet.step);
        }
        let bridge = bridge(sheet.meter, index, bar);
        if let Bridge::Rise = bridge {
            let from = f32::from(bar.strength) / 5.0;
            for &(piece, drawing) in rise(sheet.meter) {
                for (step, force) in hits(drawing) {
                    let part = step as f32 / steps as f32;
                    hit(piece, step, force * (from + (1.0 - from) * part), long);
                }
            }
            continue;
        }
        let stop = match &bridge {
            Bridge::Fill((from, _)) => *from,
            Bridge::Stop => steps / 2 + 1,
            _ => steps,
        };
        for (piece, drawings) in groove(sheet.meter, sheet.style, bar.strength) {
            for (step, force) in hits(turn(drawings, bar)).filter(|(step, _)| *step < stop) {
                hit(*piece, step, force * level, long);
            }
        }
        if let Bridge::Fill((_, lanes)) = bridge {
            for &(piece, drawing) in lanes {
                for (step, force) in hits(drawing) {
                    hit(piece, step, force * level, long);
                }
            }
        }
    }
    sorted(strikes)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Un dibujo mal escrito no se nota hasta que alguien lo escucha.
    #[test]
    fn every_drawing_fits_its_bar() {
        for meter in [Meter::Four, Meter::Three, Meter::Six] {
            let steps = meter.steps();
            let mut drawings: Vec<&str> = Vec::new();
            for style in Style::ALL {
                for strength in 1..=4 {
                    drawings
                        .extend(groove(meter, style, strength).iter().flat_map(|(_, all)| *all));
                }
            }
            for (from, lanes) in small(meter).iter().chain(big(meter)) {
                for (_, drawing) in *lanes {
                    assert!(hits(drawing).all(|(step, _)| step >= *from), "{meter:?} {drawing}");
                    drawings.push(drawing);
                }
            }
            drawings.extend(rise(meter).iter().map(|(_, drawing)| *drawing));
            for drawing in drawings {
                assert_eq!(drawing.len(), steps, "{meter:?} {drawing}");
                let known = |sign| sign == b'.' || super::super::force(sign).is_some();
                assert!(drawing.bytes().all(known), "{drawing}");
            }
        }
    }
}
