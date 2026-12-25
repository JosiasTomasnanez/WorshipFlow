//! Sonidos inventados para las pruebas.

use std::f32::consts::TAU;

pub const RATE: u32 = 14_700;

/// Un azar que da siempre lo mismo.
pub struct Chance(pub u32);

impl Chance {
    pub fn next(&mut self) -> f32 {
        self.0 = self.0.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (self.0 >> 8) as f32 / (1 << 23) as f32 - 1.0
    }
}

pub struct Tape(pub Vec<f32>);

impl Tape {
    pub fn new(seconds: f64) -> Self {
        Self(vec![0.0; (seconds * f64::from(RATE)) as usize])
    }

    /// Suma un sonido desde ese segundo. `sound` dice cuánto vale en cada momento.
    pub fn add(&mut self, at: f64, lasts: f64, mut sound: impl FnMut(f32) -> f32) {
        let from = (at * f64::from(RATE)).round() as usize;
        let long = (lasts * f64::from(RATE)) as usize;
        for n in 0..long {
            if let Some(cell) = self.0.get_mut(from + n) {
                *cell += sound(n as f32 / RATE as f32);
            }
        }
    }

    pub fn tick(&mut self, at: f64, (hertz, loud): (f32, f32)) {
        self.add(at, 0.03, |time| loud * (1.0 - time / 0.03) * (TAU * hertz * time).sin());
    }

    /// Algo parecido a una palabra: dos vocales, cada una con sus dos alturas.
    pub fn say(&mut self, at: f64, vowels: &[(f32, f32)], loud: f32) {
        for (n, (low, high)) in vowels.iter().enumerate() {
            self.add(at + 0.16 * n as f64, 0.17, |time| {
                let throat = (TAU * 130.0 * time).sin().max(0.0);
                let around = (time / 0.02).min((0.17 - time) / 0.02).clamp(0.0, 1.0);
                loud * around
                    * throat
                    * ((TAU * low * time).sin() + 0.6 * (TAU * high * time).sin())
            });
        }
    }

    pub fn hiss(&mut self, loud: f32) {
        let mut chance = Chance(7);
        self.0.iter_mut().for_each(|cell| *cell += loud * chance.next());
    }
}

pub const ONE: (f32, f32) = (1760.0, 0.8);
pub const BEAT: (f32, f32) = (1170.0, 0.6);
pub const HALF: (f32, f32) = (900.0, 0.2);

pub const CHORUS: &[(f32, f32)] = &[(450.0, 900.0), (400.0, 800.0)];
pub const VERSE: &[(f32, f32)] = &[(500.0, 2000.0), (450.0, 850.0)];
pub const TWO: &[(f32, f32)] = &[(420.0, 830.0)];
pub const THREE: &[(f32, f32)] = &[(520.0, 1900.0)];
pub const FOUR: &[(f32, f32)] = &[(750.0, 1300.0), (430.0, 850.0)];
