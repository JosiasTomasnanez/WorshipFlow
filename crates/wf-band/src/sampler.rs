//! Hace sonar las notas grabadas: cada una a su altura, a su tiempo y con su fuerza.

use std::f64::consts::{PI, TAU};
use std::sync::OnceLock;

use crate::effects::{placed, Frame};
use crate::sounds::{Sound, Voice, PAD};
use crate::SAMPLE_RATE;

const RATE: f64 = SAMPLE_RATE as f64;

/// Una nota por tocar.
#[derive(Debug, Clone, PartialEq)]
pub struct Strike {
    /// En qué cuadro se la tiene que oír.
    pub at: f64,
    /// Cuántos cuadros se la sostiene.
    pub length: f64,
    /// Con cuál de los instrumentos de la pista.
    pub voice: usize,
    pub note: f64,
    /// Qué tan fuerte, de 0 a 1. Cambia el volumen y también el color.
    pub force: f32,
    /// Qué tan cerca está el micrófono: cambia solo el volumen. A una guitarra punteada se lo acerca.
    pub near: f32,
    /// De la izquierda (-1) a la derecha (1).
    pub pan: f32,
    /// En qué cuerda: una nota nueva corta a la que venía sonando en la misma.
    pub string: Option<u8>,
    /// Con otra grabación que la que le tocaría: dos guitarras tocando lo mismo no suenan iguales.
    pub other: bool,
}

/// Cómo responde un instrumento.
#[derive(Debug, Clone, Copy)]
pub struct Touch {
    /// Cuánto se lo oye en su pista.
    pub gain: f32,
    /// Cuánto tarda en aparecer y en apagarse, en segundos.
    pub attack: f64,
    pub release: f64,
    /// Hasta qué frecuencia llega tocado despacio: lo suave es también más opaco.
    pub dull: f64,
    /// Una cuerda pulsada se sigue apagando cuando se termina lo grabado. Una sostenida, no.
    pub plucked: bool,
}

/// Con toda la fuerza, el filtro no saca nada de lo que se oye.
const OPEN: f64 = 40_000.0;
/// Lo que tarda en apagarse del todo una cuerda pulsada, desde que se termina lo grabado.
const WANE: f64 = 10.0;
/// Cuánto tarda en callarse una cuerda que se vuelve a tocar.
const CUT: f64 = 0.012;
/// Lo más que puede tardar una grabación en llegar al golpe, en segundos.
const EARLIEST: f64 = 0.12;
/// Cuántas muestras se miran para saber cuánto vale la señal entre dos.
pub const TAPS: usize = 8;
const PHASES: usize = 1024;

/// Los pesos para leer entre dos muestras, según qué tan cerca se está de cada una.
fn weights() -> &'static [[f32; TAPS]] {
    static TABLE: OnceLock<Vec<[f32; TAPS]>> = OnceLock::new();
    TABLE.get_or_init(|| {
        (0..=PHASES)
            .map(|phase| {
                let part = phase as f64 / PHASES as f64;
                let raw: [f64; TAPS] = std::array::from_fn(|tap| {
                    let x = tap as f64 - (TAPS / 2 - 1) as f64 - part;
                    let sinc = if x == 0.0 { 1.0 } else { (PI * x).sin() / (PI * x) };
                    let near = (x / (TAPS / 2) as f64).clamp(-1.0, 1.0);
                    sinc * (0.5 + 0.5 * (PI * near).cos())
                });
                let sum: f64 = raw.iter().sum();
                raw.map(|weight| (weight / sum) as f32)
            })
            .collect()
    })
}

/// Una nota sonando, o por sonar.
struct Ringing<'a> {
    sound: &'a Sound,
    /// En qué muestra de la grabación va, y cuántas avanza por cuadro.
    at: f64,
    pace: f64,
    gain: Frame,
    /// En qué cuadros de la canción empieza, se suelta y la corta otra.
    from: f64,
    until: f64,
    cut: f64,
    level: f32,
    rise: f32,
    fall: f32,
    /// Lo que se fue apagando sola, y cuánto baja por cuadro desde que se repite.
    tail: f32,
    wane: f32,
    voice: usize,
    string: Option<u8>,
    /// Cuánto deja pasar el filtro, y lo que recuerda de cada lado.
    open: f32,
    past: Frame,
}

/// Las notas de una pista, a medida que se tocan.
pub struct Player<'a> {
    voices: Vec<(&'a Voice, Touch)>,
    /// De la última a la primera: se van sacando de atrás.
    strikes: Vec<Strike>,
    ringing: Vec<Ringing<'a>>,
    at: f64,
}

impl<'a> Player<'a> {
    pub fn new(voices: Vec<(&'a Voice, Touch)>, mut strikes: Vec<Strike>) -> Self {
        strikes.sort_by(|a, b| b.at.total_cmp(&a.at));
        Self { voices, strikes, ringing: Vec::new(), at: 0.0 }
    }

    /// Suma a `out` lo que suena en los cuadros que siguen.
    pub fn play(&mut self, out: &mut [Frame]) {
        let end = self.at + out.len() as f64;
        // Una grabación empieza antes de que se oiga el golpe, así que hay que mirar un poco más allá.
        while self.strikes.last().is_some_and(|strike| strike.at < end + EARLIEST * RATE) {
            if let Some(strike) = self.strikes.pop() {
                self.start(&strike);
            }
        }
        let at = self.at;
        self.ringing.retain_mut(|note| note.sound(out, at));
        self.at = end;
    }

    fn start(&mut self, strike: &Strike) {
        let Some(&(voice, touch)) = self.voices.get(strike.voice) else { return };
        let Some((sound, tuned)) = choose(voice, strike) else { return };
        let pace = 2_f64.powf((tuned - sound.note) / 12.0) * sound.rate / RATE;
        let early = (strike.at - sound.lead as f64 / pace).round();
        let from = early.max(self.at);
        if strike.string.is_some() {
            let same = |note: &&mut Ringing| {
                note.voice == strike.voice && note.string == strike.string && note.from <= from
            };
            self.ringing.iter_mut().filter(same).for_each(|note| note.cut = note.cut.min(from));
        }
        let volume = strike.force * strike.near * touch.gain * sound.gain;
        let gain = placed(strike.pan).map(|side| side * volume);
        let cutoff = touch.dull * (OPEN / touch.dull).powf(f64::from(strike.force.min(1.0)));
        let attack = touch.attack * RATE;
        self.ringing.push(Ringing {
            sound,
            at: PAD as f64 + (from - early) * pace,
            pace,
            gain,
            from,
            until: strike.at + strike.length,
            cut: f64::INFINITY,
            level: if attack >= 1.0 { 0.0 } else { 1.0 },
            rise: if attack >= 1.0 { (1.0 / attack) as f32 } else { 1.0 },
            fall: fading(touch.release),
            tail: 1.0,
            wane: if touch.plucked { fading(WANE) } else { 1.0 },
            voice: strike.voice,
            string: strike.string,
            open: 1.0 - (-TAU * cutoff / RATE).exp() as f32,
            past: [0.0; 2],
        });
    }
}

/// Lo que baja por cuadro algo que se apaga (sesenta decibeles) en esos segundos.
fn fading(seconds: f64) -> f32 {
    0.001_f64.powf(1.0 / (seconds * RATE).max(1.0)) as f32
}

/// La grabación más cercana a esa nota, y la nota a la que hay que llevarla.
fn choose<'a>(voice: &'a Voice, strike: &Strike) -> Option<(&'a Sound, f64)> {
    let mut near: Vec<&Sound> = voice.iter().collect();
    near.sort_by(|a, b| {
        let far = |sound: &Sound| (sound.note - strike.note).abs();
        far(a).total_cmp(&far(b))
    });
    let first = *near.first()?;
    if !strike.other {
        return Some((first, strike.note));
    }
    // La otra guitarra está afinada apenas distinta.
    match near.get(1) {
        Some(second) if (second.note - strike.note).abs() < 5.5 => {
            Some((second, strike.note + 0.03))
        }
        _ => Some((first, strike.note + 0.06)),
    }
}

impl Ringing<'_> {
    /// Suma lo suyo. `false` si ya se apagó.
    fn sound(&mut self, out: &mut [Frame], now: f64) -> bool {
        let mut at = ((self.from - now).max(0.0) as usize).min(out.len());
        while at < out.len() {
            let time = now + at as f64;
            let (rise, fall) = if time >= self.cut {
                (0.0, fading(CUT))
            } else if time >= self.until {
                (0.0, self.fall)
            } else {
                (self.rise, 1.0)
            };
            // Hasta que se suelte o la corten, sigue todo igual.
            let next = [self.cut, self.until]
                .into_iter()
                .filter(|&change| change > time)
                .map(|change| (change - now).ceil())
                .fold(out.len() as f64, f64::min);
            let stop = (next as usize).clamp(at + 1, out.len());
            let alive = match self.sound.sides.as_slice() {
                [one] => self.stretch(&mut out[at..stop], [one, one], true, rise, fall),
                [left, right, ..] => {
                    self.stretch(&mut out[at..stop], [left, right], false, rise, fall)
                }
                [] => false,
            };
            if !alive {
                return false;
            }
            at = stop;
        }
        true
    }

    fn stretch(
        &mut self,
        out: &mut [Frame],
        [left, right]: [&[f32]; 2],
        mono: bool,
        rise: f32,
        fall: f32,
    ) -> bool {
        let table = weights();
        let end = left.len().min(right.len()).saturating_sub(TAPS / 2) as f64;
        let read = |side: &[f32], whole: usize, phase: usize| -> f32 {
            let Some(near) = side.get(whole + 1 - TAPS / 2..=whole + TAPS / 2) else { return 0.0 };
            let mut lanes = [0.0; TAPS / 2];
            for (lane, sum) in lanes.iter_mut().enumerate() {
                let late = lane + TAPS / 2;
                *sum = near[lane] * table[phase][lane] + near[late] * table[phase][late];
            }
            lanes.iter().sum()
        };
        let (repeated, turn) = match &self.sound.looped {
            Some(range) => (range.start as f64, range.len() as f64),
            None => (f64::INFINITY, 0.0),
        };
        for frame in out {
            if self.at >= end {
                if turn == 0.0 {
                    return false;
                }
                self.at -= turn;
            }
            if self.at >= repeated {
                self.tail *= self.wane;
            }
            let whole = self.at as usize;
            let phase = ((self.at - whole as f64) * PHASES as f64 + 0.5) as usize;
            self.level = (self.level + rise).min(1.0) * fall;
            let level = self.level * self.tail;
            let first = read(left, whole, phase);
            self.past[0] += self.open * (first - self.past[0]);
            if mono {
                frame[0] += self.past[0] * level * self.gain[0];
                frame[1] += self.past[0] * level * self.gain[1];
            } else {
                let second = read(right, whole, phase);
                self.past[1] += self.open * (second - self.past[1]);
                frame[0] += self.past[0] * level * self.gain[0];
                frame[1] += self.past[1] * level * self.gain[1];
            }
            self.at += self.pace;
        }
        (self.level > 1e-4 || rise > 0.0) && self.tail > 1e-3
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const TOUCH: Touch =
        Touch { gain: 1.0, attack: 0.0, release: 0.05, dull: 18_000.0, plucked: false };

    /// Un tono grabado a cierta altura.
    fn tone(note: f64, rate: f64, seconds: f64) -> Sound {
        let frequency = 440.0 * 2_f64.powf((note - 69.0) / 12.0);
        let samples = (0..(seconds * rate) as usize)
            .map(|n| (TAU * frequency * n as f64 / rate).sin() as f32)
            .collect();
        Sound { note, rate, sides: vec![padded(samples)], looped: None, lead: 0, gain: 1.0 }
    }

    fn padded(samples: Vec<f32>) -> Vec<f32> {
        [vec![0.0; PAD], samples, vec![0.0; TAPS]].concat()
    }

    fn strike(at: f64, note: f64) -> Strike {
        let length = RATE;
        Strike {
            at,
            length,
            voice: 0,
            note,
            force: 1.0,
            near: 1.0,
            pan: -1.0,
            string: None,
            other: false,
        }
    }

    /// Lo toca de a pedazos, como en la app.
    fn play(voice: &Voice, touch: Touch, strikes: Vec<Strike>, frames: usize) -> Vec<f32> {
        let mut player = Player::new(vec![(voice, touch)], strikes);
        let mut out = vec![[0.0; 2]; frames];
        out.chunks_mut(1000).for_each(|block| player.play(block));
        out.iter().map(|frame| frame[0]).collect()
    }

    fn frequency(sound: &[f32]) -> f64 {
        let crossings: Vec<f64> = (1..sound.len())
            .filter(|&n| sound[n - 1] < 0.0 && sound[n] >= 0.0)
            .map(|n| n as f64 - f64::from(sound[n] / (sound[n] - sound[n - 1])))
            .collect();
        let laps = (crossings.len() - 1) as f64;
        RATE * laps / (crossings[crossings.len() - 1] - crossings[0])
    }

    #[test]
    fn plays_any_note_from_one_recording() {
        for rate in [22_050.0, 44_100.0] {
            let voice = vec![tone(60.0, rate, 2.0)];
            for note in [55.0, 60.0, 62.5, 67.0] {
                let sound = play(&voice, TOUCH, vec![strike(0.0, note)], 20_000);
                let expected = 440.0 * 2_f64.powf((note - 69.0) / 12.0);
                let heard = frequency(&sound[1000..]);
                assert!((heard / expected - 1.0).abs() < 1e-4, "{note}: {heard} y no {expected}");
            }
        }
    }

    /// Leer entre dos muestras agrega ruido. Tiene que quedar muy abajo de lo que suena.
    #[test]
    fn changing_the_note_does_not_dirty_it() {
        let voice = vec![tone(84.0, 44_100.0, 1.0)];
        let sound = play(&voice, TOUCH, vec![strike(0.0, 86.0)], 30_000);
        let frequency = 440.0 * 2_f64.powf((86.0 - 69.0) / 12.0);
        let piece = &sound[5000..25_000];
        let wave = |n: usize| (TAU * frequency * n as f64 / RATE).sin_cos();
        let scale = 2.0 / piece.len() as f64;
        let (mut sin, mut cos) = (0.0, 0.0);
        // Dos vueltas: el pedazo no tiene un número justo de ondas.
        for _ in 0..2 {
            let mut left = (0.0, 0.0);
            for (n, &sample) in piece.iter().enumerate() {
                let (s, c) = wave(n);
                let rest = f64::from(sample) - sin * s - cos * c;
                left = (left.0 + rest * s, left.1 + rest * c);
            }
            (sin, cos) = (sin + left.0 * scale, cos + left.1 * scale);
        }
        let (mut dirt, mut whole) = (0.0, 0.0);
        for (n, &sample) in piece.iter().enumerate() {
            let (s, c) = wave(n);
            dirt += (f64::from(sample) - sin * s - cos * c).powi(2);
            whole += f64::from(sample).powi(2);
        }
        let dirt = 10.0 * (dirt / whole).log10();
        assert!(dirt < -60.0, "{dirt} dB");
    }

    #[test]
    fn a_drum_sounds_exactly_as_recorded_and_on_time() {
        let samples: Vec<f32> =
            (0..3000).map(|n| ((n * 7919) % 200) as f32 / 100.0 - 1.0).collect();
        let sound = Sound {
            note: 60.0,
            rate: RATE,
            sides: vec![padded(samples.clone())],
            looped: None,
            lead: 100,
            gain: 1.0,
        };
        let heard = play(&vec![sound], TOUCH, vec![strike(2500.0, 60.0)], 6000);
        // El golpe está en la muestra 100: ahí es donde se lo tiene que oír.
        assert!(heard[..2400].iter().all(|&sample| sample == 0.0));
        for (n, sample) in samples.iter().enumerate() {
            assert!((heard[2400 + n] - sample).abs() < 0.01, "{n}");
        }
    }

    #[test]
    fn what_starts_before_the_song_keeps_its_place() {
        let mut sound = tone(60.0, RATE, 1.0);
        sound.lead = 500;
        let voice = vec![sound];
        let late = play(&voice, TOUCH, vec![strike(3000.0, 60.0)], 9000);
        let soon = play(&voice, TOUCH, vec![strike(0.0, 60.0)], 6000);
        for n in 200..5000 {
            assert!((late[3000 + n] - soon[n]).abs() < 1e-3, "{n}");
        }
    }

    #[test]
    fn a_looped_note_lasts_as_long_as_asked() {
        let mut sound = tone(69.0, RATE, 0.5);
        // Un pedazo con vueltas enteras de la onda se repite sin que se note.
        let lap = RATE / 440.0;
        let from = PAD + (lap * 50.0).round() as usize;
        let to = PAD + (lap * 150.0).round() as usize;
        sound.sides[0].truncate(to);
        let again = sound.sides[0][from..from + TAPS].to_vec();
        sound.sides[0].extend(again);
        sound.looped = Some(from..to);
        let mut long = strike(0.0, 69.0);
        long.length = 3.0 * RATE;
        let heard = play(&vec![sound], TOUCH, vec![long], 4 * RATE as usize);
        let around = |time: f64| {
            let at = (time * RATE) as usize;
            heard[at..at + 2000].iter().fold(0.0_f32, |max, s| max.max(s.abs()))
        };
        assert!((around(2.9) - 1.0).abs() < 0.02, "{}", around(2.9));
        assert!(around(3.1) < 0.01);
        let jump = heard.windows(2).map(|pair| (pair[1] - pair[0]).abs()).fold(0.0, f32::max);
        assert!(jump < 0.08, "salto de {jump}");
    }

    #[test]
    fn a_string_plays_one_note_at_a_time() {
        let voice = vec![tone(60.0, RATE, 2.0)];
        let mut first = strike(0.0, 60.0);
        let mut second = strike(10_000.0, 64.0);
        (first.string, second.string) = (Some(1), Some(1));
        let together = play(&voice, TOUCH, vec![first, second.clone()], 20_000);
        let alone = play(&voice, TOUCH, vec![second], 20_000);
        let after = 10_000 + (2.0 * CUT * RATE) as usize;
        for n in after..20_000 {
            assert!((together[n] - alone[n]).abs() < 0.01, "{n}");
        }
    }

    #[test]
    fn the_second_guitar_uses_another_recording() {
        let voice = vec![tone(60.0, RATE, 1.0), tone(64.0, RATE, 1.0)];
        let mut first = strike(0.0, 61.0);
        assert_eq!(choose(&voice, &first).unwrap().0.note, 60.0);
        first.other = true;
        assert_eq!(choose(&voice, &first).unwrap().0.note, 64.0);
        assert_eq!(choose(&vec![tone(60.0, RATE, 0.1)], &first).unwrap().0.note, 60.0);
    }
}
