//! Lo que toca cada uno según el estilo y la fuerza de la parte.
//!
//! Los dibujos rítmicos van escritos como en una grilla de batería: un signo por semicorchea. `X` es un
//! golpe acentuado, `x` uno común, `o` uno suave, `-` uno que casi no se oye y `.` nada.

pub mod bass;
pub mod drums;
pub mod guitars;
pub mod held;
pub mod keys;
pub mod percussion;

use crate::sampler::Strike;
use crate::score::{Bar, Sheet};

/// Cuánto suena un golpe según su signo.
fn force(sign: u8) -> Option<f32> {
    match sign {
        b'X' => Some(1.0),
        b'x' => Some(0.8),
        b'o' => Some(0.55),
        b'-' => Some(0.32),
        _ => None,
    }
}

/// Los golpes de un dibujo, con su lugar y su fuerza.
fn hits(drawing: &str) -> impl Iterator<Item = (usize, f32)> + '_ {
    drawing.bytes().enumerate().filter_map(|(step, sign)| Some((step, force(sign)?)))
}

/// Un número entre -1 y 1 que parece al azar, pero es siempre el mismo para el mismo golpe. Nadie toca
/// dos veces igual, y sin eso se nota que es una máquina.
fn chance(who: usize, bar: usize, step: usize, what: usize) -> f64 {
    let mut state = 0x9E37_79B9_7F4A_7C15_u64;
    for part in [who, bar, step, what] {
        state = (state ^ part as u64).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        state ^= state >> 29;
    }
    state = state.wrapping_mul(0x94D0_49BB_1331_11EB);
    state ^= state >> 32;
    (state >> 11) as f64 / (1_u64 << 52) as f64 - 1.0
}

/// Cuánto se corre un golpe, en cuadros, si quien toca se aparta hasta `milliseconds`.
fn drift(milliseconds: f64, who: usize, bar: usize, step: usize, what: usize) -> f64 {
    milliseconds * 44.1 * chance(who, bar, step, what)
}

/// La fuerza, apenas distinta cada vez.
fn alive(force: f32, who: usize, bar: usize, step: usize, what: usize) -> f32 {
    (force * (1.0 + 0.09 * chance(who, bar, step, what + 500) as f32)).clamp(0.0, 1.0)
}

/// Con cuánta fuerza se toca una parte, de la más suave a la más fuerte.
fn strength(bar: &Bar) -> f32 {
    [0.6, 0.72, 0.86, 1.0][usize::from(bar.strength.clamp(1, 4)) - 1]
}

/// El dibujo que le toca a ese compás: los que hay se van turnando desde que empieza la parte.
fn turn<'a>(drawings: &[&'a str], bar: &Bar) -> &'a str {
    drawings.get(bar.place % drawings.len().max(1)).copied().unwrap_or("")
}

/// El último compás se toca una vez por acorde y se deja sonar.
fn ending(sheet: &Sheet, bar: usize) -> bool {
    sheet.bars[bar].last && sheet.bars.len() > 1
}

/// Lo que tarda en apagarse el final, en cuadros.
fn ring_out(sheet: &Sheet) -> f64 {
    sheet.frames() as f64
}

/// Para dejar en orden lo que salió de varias manos.
fn sorted(mut strikes: Vec<Strike>) -> Vec<Strike> {
    strikes.sort_by(|a, b| a.at.total_cmp(&b.at));
    strikes
}
